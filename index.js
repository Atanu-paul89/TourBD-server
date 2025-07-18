
const express = require('express');
const cors = require('cors');
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
require('dotenv').config();
const jwt = require('jsonwebtoken');
const app = express();
const port = process.env.PORT || 5000;

const allowedOrigins = [process.env.FRONTEND_URL];
// Middleware
// app.use(cors());
app.use(cors({
    origin: allowedOrigins, // Allow your frontend's origin
    credentials: true, // Allow cookies/credentials to be sent (important for JWT in httpOnly cookies if you use them, or for future use)
}));
app.use(express.json());

// MongoDB Connection URI (get from your .env file)
const uri = process.env.MONGODB_URI;

// Create a MongoClient with a MongoClientOptions object to set the Stable API version
const client = new MongoClient(uri, {
    serverApi: {
        version: ServerApiVersion.v1,
        strict: true,
        deprecationErrors: true,
    }
});

async function run() {
    try {
        // Connect the client to the server (optional starting in v4.7)
        await client.connect();

        // Select your database and collections
        const database = client.db("TourBD"); // Replace "TourBD" with your actual database name
        const packagesCollection = database.collection("packages"); // Collection for tour packages
        const tourGuidesCollection = database.collection("tourGuides"); // Collection for tour guides
        const storiesCollection = database.collection("stories"); // Collection for user stories
        const usersCollection = database.collection("users");
        // In backend/index.js, near your other collection definitions
        const bookingsCollection = client.db('TourBD').collection('bookings');
        const guideApplicationsCollection = database.collection("guideApplications");

        // Send a ping to confirm a successful connection
        await client.db("admin").command({ ping: 1 });
        console.log("Pinged your deployment. You successfully connected to MongoDB!");

        // --- API Endpoints ---
        // Jwt security endpoint //
        app.post('/jwt', async (req, res) => { // Make this async
            const userEmail = req.body.email; // Expecting user email in the body
            if (!userEmail) {
                return res.status(400).send({ message: "Email is required for token generation." });
            }

            try {
                // Fetch the user from your MongoDB users collection to get full details including displayName
                const userInDb = await usersCollection.findOne({ email: userEmail });

                if (!userInDb) {
                    return res.status(404).send({ message: "User not found in database." });
                }

                // Create a payload for the token with necessary user data
                const tokenPayload = {
                    email: userInDb.email,
                    displayName: userInDb.displayName, // Include the display name from DB
                    role: userInDb.role, // Also include the role for easier access on frontend
                    // Add any other non-sensitive data you might need frequently
                };

                const token = jwt.sign(tokenPayload, process.env.ACCESS_TOKEN_SECRET, { expiresIn: '1h' });
                res.send({ token });
            } catch (error) {
                console.error("Error generating JWT:", error);
                res.status(500).send({ message: "Failed to generate token.", error: error.message });
            }
        });

        const verifyAdmin = async (req, res, next) => {
            const email = req.user.email;
            const query = { email: email };
            const user = await usersCollection.findOne(query);
            const isAdmin = user?.role === 'admin';
            if (!isAdmin) {
                return res.status(403).send({ message: 'forbidden access' });
            }
            next();
        }

            // **** //
        // const verifyGuide = async (req, res, next) => {
        //     const email = req.user.email;
        //     const query = { email: email };
        //     const user = await usersCollection.findOne(query);
        //     const isGuide = user?.role === 'tour_guide';
        //     if (!isGuide) {
        //         return res.status(403).send({ message: 'forbidden access: not a guide' });
        //     }
        //     next();
        // }



        // Import and use the verifyToken middleware for protected routes
        const verifyToken = require('./middlewares/verifyToken')

        // Root route
        app.get('/', (req, res) => {
            res.send('TourBD Server is running!');
        });

        // Get all packages (for All Trips page)
        app.get('/packages', async (req, res) => {
            try {
                const packages = await packagesCollection.find({}).toArray();
                res.send(packages);
            } catch (error) {
                console.error("Error fetching packages:", error);
                res.status(500).send({ message: "Failed to fetch packages" });
            }
        });

        // Get a single package by ID (for Package Details page)
        app.get('/packages/:id', async (req, res) => {
            try {
                const id = req.params.id;
                const query = { _id: new ObjectId(id) };
                const package = await packagesCollection.findOne(query);
                if (!package) {
                    return res.status(404).send({ message: "Package not found" });
                }
                res.send(package);
            } catch (error) {
                console.error("Error fetching single package:", error);
                res.status(500).send({ message: "Failed to fetch package" });
            }
        });

        // Get all stories (for Community page)
        app.get('/stories', async (req, res) => {
            try {
                const stories = await storiesCollection.find({}).toArray();
                res.send(stories);
            } catch (error) {
                console.error("Error fetching stories:", error);
                res.status(500).send({ message: "Failed to fetch stories" });
            }
        });

        // NEW: POST endpoint to add a new story (PROTECTED ROUTE)
        app.post('/stories', verifyToken, async (req, res) => {
            try {
                const { title, story } = req.body;
                // Get author details from the authenticated user token (req.user)
                const authorEmail = req.user.email;
                const authorName = req.user.displayName || req.user.name || 'Anonymous'; // req.user might have 'name' or 'displayName'

                // Basic validation
                if (!title || !story || !authorEmail) {
                    return res.status(400).send({ message: "Title, story content, and author email are required." });
                }

                // Construct the document to insert
                const newStoryDocument = {
                    title: title,
                    story: story,
                    author: {
                        email: authorEmail,
                        name: authorName,
                    },
                    date: new Date(), // Store current server time as a Date object
                    status: 'pending' // Default status, can be changed by admin later
                    // If you add image upload, add `imageUrl` here
                };

                const result = await storiesCollection.insertOne(newStoryDocument);

                // Add the _id generated by MongoDB to the response
                newStoryDocument._id = result.insertedId;

                res.status(201).send({
                    message: "Story added successfully!",
                    story: newStoryDocument,
                    insertedId: result.insertedId
                });
            } catch (error) {
                console.error('Error adding story:', error);
                res.status(500).send({ message: 'Failed to add story.', error: error.message });
            }
        });

        // Endpoint to get stories submitted by the logged-in user
        app.get('/stories/my-stories', verifyToken, async (req, res) => {
            try {
                const userEmail = req.query.email; // Get email from query parameter
                // Ensure the email in the query matches the email in the verified token
                if (req.user.email !== userEmail) {
                    return res.status(403).send({ message: "Forbidden: You can only view your own stories." });
                }

                const query = { 'author.email': userEmail };
                const cursor = storiesCollection.find(query);
                const myStories = await cursor.toArray();
                res.status(200).send(myStories);
            } catch (error) {
                console.error("Error fetching user's stories:", error);
                res.status(500).send({ message: "Failed to fetch stories." });
            }
        });

        // Endpoint to allow a user to update their own profile (e.g., displayName, photoURL, bio) ///*** *//
        app.patch('/users/:email', verifyToken, async (req, res) => {
            try {
                const userEmailFromParams = req.params.email; // Email from the URL
                const authenticatedUserEmail = req.user.email; // Email from the authenticated token
                const updateData = req.body; // Data to update (e.g., { displayName: "New Name", photoURL: "new_url.jpg", bio: "My new bio" })

                // Authorization check: Ensure the user updating is the same as the authenticated user
                if (userEmailFromParams !== authenticatedUserEmail) {
                    return res.status(403).send({ message: "Forbidden: You can only update your own profile." });
                }

                // Construct the update document, excluding sensitive fields like 'role' or '_id'
                const fieldsToUpdate = {};
                if (updateData.displayName) fieldsToUpdate.displayName = updateData.displayName;
                if (updateData.photoURL) fieldsToUpdate.photoURL = updateData.photoURL;
                if (updateData.name) fieldsToUpdate.name = updateData.name; // In case you use 'name' instead of 'displayName'
                if (updateData.bio) fieldsToUpdate.bio = updateData.bio; // Example of a new field like 'bio'

                if (Object.keys(fieldsToUpdate).length === 0) {
                    return res.status(400).send({ message: "No valid fields provided for update." });
                }

                const query = { email: authenticatedUserEmail };
                const updateDoc = { $set: fieldsToUpdate };

                const result = await usersCollection.updateOne(query, updateDoc);

                if (result.matchedCount === 0) {
                    return res.status(404).send({ message: "User not found." });
                }
                if (result.modifiedCount === 0) {
                    return res.status(200).send({ message: "No changes made to the user profile." });
                }

                res.status(200).send({ message: "Profile updated successfully!", modifiedCount: result.modifiedCount });

            } catch (error) {
                console.error("Error updating user profile:", error);
                res.status(500).send({ message: "Failed to update profile.", error: error.message });
            }
        });

        // Endpoint to get a single story by ID (for editing)
        app.get('/stories/:id', verifyToken, async (req, res) => {
            try {
                const storyId = req.params.id;
                const query = { _id: new ObjectId(storyId) };
                const story = await storiesCollection.findOne(query);

                if (!story) {
                    return res.status(404).send({ message: "Story not found." });
                }

                // Optional: Add an authorization check if only authors can view their story details directly
                // if (req.user.email !== story.author.email) {
                //     return res.status(403).send({ message: "Forbidden: You can only view your own story details." });
                // }

                res.status(200).send(story);
            } catch (error) {
                console.error("Error fetching single story:", error);
                res.status(500).send({ message: "Failed to fetch story.", error: error.message });
            }
        });

        // Endpoint to update a specific story
        app.patch('/stories/:id', verifyToken, async (req, res) => {
            try {
                const storyId = req.params.id; // Get story ID from URL parameter
                const updatedStoryData = req.body; // Get updated data from request body
                const query = { _id: new ObjectId(storyId) };

                // Find the existing story to check authorization
                const existingStory = await storiesCollection.findOne(query);

                if (!existingStory) {
                    return res.status(404).send({ message: "Story not found." });
                }

                // Authorization: Ensure the user updating the story is its author
                if (req.user.email !== existingStory.author.email) {
                    return res.status(403).send({ message: "Forbidden: You can only edit your own stories." });
                }

                // Prepare the update document
                const updateDoc = {
                    $set: {
                        title: updatedStoryData.title,
                        story: updatedStoryData.story, // Assuming these are the fields to update
                        // You might also update author name if it changes, or other fields
                        lastUpdatedAt: new Date(), // Add a timestamp for the last update
                        // Note: Do not allow direct update of 'author.email' or '_id' via this endpoint
                    },
                };

                const result = await storiesCollection.updateOne(query, updateDoc);

                if (result.matchedCount === 0) {
                    return res.status(404).send({ message: "Story not found or no changes made." });
                }
                res.status(200).send({ message: "Story updated successfully", modifiedCount: result.modifiedCount });

            } catch (error) {
                console.error("Error updating story:", error);
                res.status(500).send({ message: "Failed to update story.", error: error.message });
            }
        });

        // Endpoint to delete a story
        app.delete('/stories/:id', verifyToken, async (req, res) => {
            try {
                const storyId = req.params.id; // Get story ID from URL parameter
                const query = { _id: new ObjectId(storyId) };
                const storyToDelete = await storiesCollection.findOne(query);

                if (!storyToDelete) {
                    return res.status(404).send({ message: "Story not found." });
                }

                // Authorization: Ensure the user deleting the story is its author
                if (req.user.email !== storyToDelete.author.email) {
                    return res.status(403).send({ message: "Forbidden: You can only delete your own stories." });
                }

                const result = await storiesCollection.deleteOne(query);
                res.status(200).send(result);
            } catch (error) {
                console.error("Error deleting story:", error);
                res.status(500).send({ message: "Failed to delete story." });
            }
        });

        // Endpoint to get guide applications for a specific user (Tourist can check their own)
        app.get('/guide-applications/user/:email', verifyToken, async (req, res) => {
            try {
                const applicantEmail = req.params.email;
                // Ensure the email in the URL matches the email in the verified token
                if (req.user.email !== applicantEmail) {
                    return res.status(403).send({ message: "Forbidden: You can only view your own applications." });
                }

                const query = { applicantEmail: applicantEmail };
                const applications = await guideApplicationsCollection.find(query).toArray();
                res.status(200).send(applications);
            } catch (error) {
                console.error("Error fetching user's guide applications:", error);
                res.status(500).send({ message: "Failed to fetch applications.", error: error.message });
            }
        });

        app.get('/tourGuides', async (req, res) => {
            try {
                const tourGuides = await tourGuidesCollection.find({}).toArray();
                res.send(tourGuides);
            } catch (error) {
                console.error("Error fetching tour guides:", error);
                res.status(500).send({ message: "Failed to fetch tour guides" });
            }
        });

        // Get a single tour guide by ID
        app.get('/tour-guides/:id', async (req, res) => {
            try {
                const id = req.params.id;
                // Check if the ID is a valid MongoDB ObjectId
                if (!ObjectId.isValid(id)) {
                    return res.status(400).send({ message: 'Invalid tour guide ID format' });
                }
                const query = { _id: new ObjectId(id) };
                const guide = await tourGuidesCollection.findOne(query);
                if (!guide) {
                    return res.status(404).send({ message: "Tour guide not found" });
                }
                res.send(guide);
            } catch (error) {
                console.error("Error fetching single tour guide:", error);
                res.status(500).send({ message: "Failed to fetch tour guide" });
            }
        });

        // NEW: Endpoint to get a user by email
        // This is crucial for your AuthProvider to fetch the user's role
        app.get('/users/email/:email', async (req, res) => {
            try {
                const email = req.params.email;
                const user = await usersCollection.findOne({ email: email });
                if (!user) {
                    return res.status(404).send({ message: "User not found" });
                }
                // Only send necessary fields, exclude sensitive ones if any
                res.send({ _id: user._id, email: user.email, role: user.role, name: user.name, photoURL: user.photoURL });
            } catch (error) {
                console.error("Error fetching user by email:", error);
                res.status(500).send({ message: "Failed to fetch user data" });
            }
        });

        // NEW: Endpoint to add/save a user after Firebase registration/login
        // This will be called from your AuthProvider after a successful Firebase sign-up/in.
        // It ensures the user's role is stored in your MongoDB.
        app.post('/users', async (req, res) => {
            try {
                const { email, displayName, photoURL } = req.body; // Data from Firebase user
                const initialRole = 'tourist'; // Default role for new sign-ups

                // Check if user already exists
                const existingUser = await usersCollection.findOne({ email: email });

                if (existingUser) {
                    return res.status(200).send({ message: "User already exists", user: existingUser });
                }

                const newUser = {
                    email,
                    displayName,
                    photoURL,
                    role: initialRole, // Assign default role
                    createdAt: new Date(),
                };

                const result = await usersCollection.insertOne(newUser);
                res.status(201).send({ message: "User registered in DB successfully", user: newUser, insertedId: result.insertedId });
            } catch (error) {
                console.error("Error saving user to DB:", error);
                res.status(500).send({ message: "Failed to save user" });
            }
        });

        // NEW: Endpoint to update a user's role (e.g., admin changing a tourist to tour_guide)
        app.patch('/users/:id/role', async (req, res) => {
            try {
                const id = req.params.id;
                const { role } = req.body;
                if (!ObjectId.isValid(id)) {
                    return res.status(400).send({ message: 'Invalid user ID format' });
                }
                if (!role || !['tourist', 'tour_guide', 'admin'].includes(role)) {
                    return res.status(400).send({ message: 'Invalid role provided' });
                }

                const query = { _id: new ObjectId(id) };
                const updateDoc = { $set: { role: role } };
                const result = await usersCollection.updateOne(query, updateDoc);

                if (result.matchedCount === 0) {
                    return res.status(404).send({ message: 'User not found' });
                }
                res.send({ message: 'User role updated successfully' });
            } catch (error) {
                console.error("Error updating user role:", error);
                res.status(500).send({ message: "Failed to update user role" });
            }
        });

        // Fetch bookings for a specific user (PROTECTED ROUTE)
        // Add verifyToken middleware here
        app.get('/bookings', verifyToken, async (req, res) => { // <--- PROTECTED
            try {
                // Ensure the email from the token matches the requested user's email (if applicable)
                // For 'my bookings', the email from the token is sufficient and correct.
                const email = req.user.email; // Get user email from the verified token

                if (!email) {
                    return res.status(400).send({ message: "User email not found in token." });
                }

                const bookings = await bookingsCollection.find({ userEmail: email }).toArray();
                res.send(bookings);
            } catch (error) {
                console.error("Error fetching user bookings:", error);
                res.status(500).send({ message: "Failed to fetch user bookings.", error: error.message });
            }
        });

        // Cancel a booking (Tourist can cancel if status is 'pending') (PROTECTED ROUTE)
        // Add verifyToken middleware here
        app.patch('/bookings/:id/cancel', verifyToken, async (req, res) => { // <--- PROTECTED
            try {
                const bookingId = req.params.id;
                const userEmail = req.user.email; // Email from the authenticated user (from token)

                const query = { _id: new ObjectId(bookingId) };
                const booking = await bookingsCollection.findOne(query);

                if (!booking) {
                    return res.status(404).send({ message: "Booking not found." });
                }

                // Crucial check: Ensure the booking belongs to the authenticated user
                if (booking.userEmail !== userEmail) {
                    return res.status(403).send({ message: "You are not authorized to cancel this booking." });
                }

                // Only allow cancellation if the status is 'pending'
                if (booking.status !== 'pending') {
                    return res.status(400).send({ message: "Only pending bookings can be cancelled." });
                }

                const updateDoc = {
                    $set: {
                        status: 'cancelled'
                    }
                };

                const result = await bookingsCollection.updateOne(query, updateDoc);

                if (result.matchedCount === 0) { // matchedCount is 0 if ID found but no change, or ID not found. Use modifiedCount if a change is expected.
                    return res.status(404).send({ message: "Booking not found or already cancelled/modified." }); // More specific error
                }
                if (result.modifiedCount === 0) {
                    return res.status(200).send({ message: "Booking status already cancelled or no change needed." });
                }


                res.send({ message: "Booking cancelled successfully!", result });
            } catch (error) {
                console.error("Error cancelling booking:", error);
                res.status(500).send({ message: "Failed to cancel booking.", error: error.message });
            }
        });

        app.post('/guide-applications', verifyToken, async (req, res) => {
            try {
                const applicationData = req.body;

                // Ensure the email in the application matches the authenticated user's email
                if (req.user.email !== applicationData.applicantEmail) {
                    return res.status(403).send({ message: "Forbidden: You can only submit applications for your own account." });
                }

                // Check if an application from this user already exists and is pending
                const existingApplication = await guideApplicationsCollection.findOne({
                    applicantEmail: applicationData.applicantEmail,
                    status: 'pending' // Or 'rejected', if you allow re-application after rejection
                });

                if (existingApplication) {
                    return res.status(400).send({ message: "You already have a pending guide application." });
                }

                // Add server-side timestamp and initial status
                applicationData.appliedAt = new Date();
                applicationData.status = 'pending'; // Ensure status is 'pending' regardless of client input

                const result = await guideApplicationsCollection.insertOne(applicationData);
                res.status(201).send(result); // 201 Created
            } catch (error) {
                console.error("Error submitting guide application:", error);
                res.status(500).send({ message: "Failed to submit application.", error: error.message });
            }
        });

        // Endpoint to get all guide applications (Admin only)
        app.get('/guide-applications', verifyToken, verifyAdmin, async (req, res) => {
            try {
                const applications = await guideApplicationsCollection.find({}).toArray();
                res.status(200).send(applications);
            } catch (error) {
                console.error("Error fetching guide applications:", error);
                res.status(500).send({ message: "Failed to fetch applications.", error: error.message });
            }
        });

        // Endpoint to approve a guide application (Admin only)
        app.patch('/guide-applications/:id/approve', verifyToken, verifyAdmin, async (req, res) => {
            try {
                const applicationId = req.params.id;
                const { email } = req.body; // Email of the applicant
                const query = { _id: new ObjectId(applicationId) };

                // 1. Update the application status to 'approved'
                const updateApplicationResult = await guideApplicationsCollection.updateOne(query, {
                    $set: { status: 'approved', approvedAt: new Date() }
                });

                if (updateApplicationResult.matchedCount === 0) {
                    return res.status(404).send({ message: "Application not found." });
                }

                // 2. Update the user's role to 'guide' in the users collection
                const updateUserRoleResult = await usersCollection.updateOne(
                    { email: email },
                    { $set: { role: 'guide' } }
                );

                res.status(200).send({
                    message: "Application approved and user role updated.",
                    modifiedCount: updateApplicationResult.modifiedCount,
                    userRoleUpdated: updateUserRoleResult.modifiedCount > 0
                });

            } catch (error) {
                console.error("Error approving guide application:", error);
                res.status(500).send({ message: "Failed to approve application.", error: error.message });
            }
        });

        // Endpoint to reject a guide application (Admin only)
        app.patch('/guide-applications/:id/reject', verifyToken, verifyAdmin, async (req, res) => {
            try {
                const applicationId = req.params.id;
                const { remarks } = req.body; // Optional rejection remarks
                const query = { _id: new ObjectId(applicationId) };

                const updateApplicationResult = await guideApplicationsCollection.updateOne(query, {
                    $set: { status: 'rejected', rejectedAt: new Date(), remarks: remarks || 'No reason provided.' }
                });

                if (updateApplicationResult.matchedCount === 0) {
                    return res.status(404).send({ message: "Application not found." });
                }
                res.status(200).send({ message: "Application rejected.", modifiedCount: updateApplicationResult.modifiedCount });

            } catch (error) {
                console.error("Error rejecting guide application:", error);
                res.status(500).send({ message: "Failed to reject application.", error: error.message });
            }
        });

        // Get assigned tours for a specific tour guide (PROTECTED ROUTE FOR GUIDES)  //*** *//
        // app.get('/assigned-tours', verifyToken, verifyGuide, async (req, res) => {
        //     try {
        //         const tourGuideEmail = req.user.email; // Email from the authenticated guide's token

        //         if (!tourGuideEmail) {
        //             return res.status(400).send({ message: "Tour guide email not found in token." });
        //         }

        //         // Find bookings where the tourGuideEmail matches and status is 'accepted' or 'pending' for the guide to manage
        //         const assignedTours = await bookingsCollection.find({
        //             tourGuideEmail: tourGuideEmail,
        //             // You might want to filter by status, e.g., only 'accepted' or 'pending' bookings
        //             // status: { $in: ['pending', 'accepted'] }
        //         }).toArray();

        //         res.send(assignedTours);
        //     } catch (error) {
        //         console.error("Error fetching assigned tours for guide:", error);
        //         res.status(500).send({ message: "Failed to fetch assigned tours.", error: error.message });
        //     }
        // });

         // ** //
        // app.patch('/bookings/:id/accept', verifyToken, verifyGuide, async (req, res) => {
        //     try {
        //         const bookingId = req.params.id;
        //         const tourGuideEmail = req.user.email; // Email from the authenticated guide's token

        //         const query = { _id: new ObjectId(bookingId) };
        //         const booking = await bookingsCollection.findOne(query);

        //         if (!booking) {
        //             return res.status(404).send({ message: "Booking not found." });
        //         }

        //         // Ensure the booking belongs to the authenticated guide
        //         if (booking.tourGuideEmail !== tourGuideEmail) {
        //             return res.status(403).send({ message: "Forbidden: You are not authorized to accept this booking." });
        //         }

        //         // Only allow acceptance if the status is 'pending'
        //         if (booking.status !== 'pending') {
        //             return res.status(400).send({ message: "Only pending bookings can be accepted." });
        //         }

        //         const updateDoc = {
        //             $set: {
        //                 status: 'accepted',
        //                 acceptedAt: new Date(),
        //                 // Potentially add any other relevant guide-specific data or notes
        //             }
        //         };

        //         const result = await bookingsCollection.updateOne(query, updateDoc);

        //         if (result.matchedCount === 0) {
        //             return res.status(404).send({ message: "Booking not found or already accepted/modified." });
        //         }
        //         if (result.modifiedCount === 0) {
        //             return res.status(200).send({ message: "Booking status already accepted or no change needed." });
        //         }

        //         res.send({ message: "Booking accepted successfully!", result });
        //     } catch (error) {
        //         console.error("Error accepting booking:", error);
        //         res.status(500).send({ message: "Failed to accept booking.", error: error.message });
        //     }
        // });

        //** *//
        // app.patch('/bookings/:id/reject', verifyToken, verifyGuide, async (req, res) => {
        //     try {
        //         const bookingId = req.params.id;
        //         const tourGuideEmail = req.user.email; // Email from the authenticated guide's token
        //         const { rejectionReason } = req.body; // Optional: allow guide to provide a reason

        //         const query = { _id: new ObjectId(bookingId) };
        //         const booking = await bookingsCollection.findOne(query);

        //         if (!booking) {
        //             return res.status(404).send({ message: "Booking not found." });
        //         }

        //         // Ensure the booking belongs to the authenticated guide
        //         if (booking.tourGuideEmail !== tourGuideEmail) {
        //             return res.status(403).send({ message: "Forbidden: You are not authorized to reject this booking." });
        //         }

        //         // Only allow rejection if the status is 'pending'
        //         if (booking.status !== 'pending') {
        //             return res.status(400).send({ message: "Only pending bookings can be rejected." });
        //         }

        //         const updateDoc = {
        //             $set: {
        //                 status: 'rejected',
        //                 rejectedAt: new Date(),
        //                 rejectionReason: rejectionReason || 'No reason provided by guide.', // Store the reason
        //             }
        //         };

        //         const result = await bookingsCollection.updateOne(query, updateDoc);

        //         if (result.matchedCount === 0) {
        //             return res.status(404).send({ message: "Booking not found or already rejected/modified." });
        //         }
        //         if (result.modifiedCount === 0) {
        //             return res.status(200).send({ message: "Booking status already rejected or no change needed." });
        //         }

        //         res.send({ message: "Booking rejected successfully!", result });
        //     } catch (error) {
        //         console.error("Error rejecting booking:", error);
        //         res.status(500).send({ message: "Failed to reject booking.", error: error.message });
        //     }
        // });


    } finally {
        // Ensures that the client will close when you finish/error
        // await client.close(); // You typically don't close the connection in a running server
    }
}
run().catch(console.dir);


app.listen(port, () => {
    console.log(`TourBD Server is running on port ${port}`);
});