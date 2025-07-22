
const express = require('express');
const cors = require('cors');
const { MongoClient, ServerApiVersion, ObjectId } = require('mongodb');
require('dotenv').config();
const jwt = require('jsonwebtoken');
const app = express();
const port = process.env.PORT || 5000;

const allowedOrigins = [process.env.FRONTEND_URL];
app.use(cors({
    origin: allowedOrigins,
    credentials: true,
}));
app.use(express.json());


const uri = process.env.MONGODB_URI;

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
        const database = client.db("TourBD");
        const packagesCollection = database.collection("packages");
        const tourGuidesCollection = database.collection("tourGuides");
        const storiesCollection = database.collection("stories");
        const usersCollection = database.collection("users");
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

        const verifyGuide = async (req, res, next) => {
            const email = req.user.email;
            const query = { email: email };
            const user = await usersCollection.findOne(query); // Assuming usersCollection is accessible
            const isGuide = user?.role === 'tour_guide';
            if (!isGuide) {
                return res.status(403).send({ message: 'forbidden access: not a guide' });
            }
            next();
        }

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
        // app.get('/stories', async (req, res) => {
        //     try {
        //         const stories = await storiesCollection.find({}).toArray();
        //         res.send(stories);
        //     } catch (error) {
        //         console.error("Error fetching stories:", error);
        //         res.status(500).send({ message: "Failed to fetch stories" });
        //     }
        // });

        // Get all stories (for Community page) with Pagination
        app.get('/stories', async (req, res) => {
            try {
                const page = parseInt(req.query.page); // Get page number from query, convert to int
                const limit = parseInt(req.query.limit); // Get limit from query, convert to int

                // Default values if not provided or invalid
                const currentPage = isNaN(page) || page < 1 ? 1 : page;
                const itemsPerPage = isNaN(limit) || limit < 1 ? 9 : limit; // Default to 9 items per page

                const skip = (currentPage - 1) * itemsPerPage;

                // Query for approved stories only
                const query = { status: 'approved' };

                // Fetch paginated stories
                // Added .sort({ date: -1 }) to show the newest stories first
                const stories = await storiesCollection.find(query)
                    .skip(skip)
                    .limit(itemsPerPage)
                    .sort({ date: -1 }) // Sort by latest date first
                    .toArray();

                // Get total count of all *approved* stories (for pagination calculation)
                const totalCount = await storiesCollection.countDocuments(query);

                // Send both the paginated stories and the total count
                res.send({ stories, totalCount });
            } catch (error) {
                console.error("Error fetching stories with pagination:", error);
                res.status(500).send({ message: "Failed to fetch stories with pagination." });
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

        // Endpoint to allow a tourist user to update their own profile (e.g., displayName, photoURL, bio) ///*** *//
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

        // New or updated: Endpoint to get a user's guide applications
        app.get('/guide-applications/user/:email', verifyToken, async (req, res) => {
            try {
                const userEmail = req.params.email;
                // Ensure the email in the request matches the authenticated user's email
                if (req.user.email !== userEmail) {
                    return res.status(403).send({ message: "Forbidden: You can only view your own applications." });
                }

                // Find all applications for this email, ordered by most recent
                const applications = await guideApplicationsCollection.find({ email: userEmail })
                    .sort({ appliedAt: -1 }) // Get the latest application first
                    .toArray();

                // It's good practice to always return an array, even if empty
                res.status(200).send(applications);

            } catch (error) {
                console.error("Error fetching user guide applications:", error);
                res.status(500).send({ message: "Failed to retrieve applications.", error: error.message });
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

        // // uploading applicatioan data to db // 
        app.post('/guide-applications', verifyToken, async (req, res) => {
            try {
                const applicationData = req.body; // Data sent from the frontend

                const authenticatedUserEmail = req.user.email;
                // Determine the final name, prioritizing authenticated user's name
                const finalApplicantName = req.user.displayName || req.user.name || applicationData.name || 'Anonymous Applicant';

                // Email validation: Ensure the application is for the authenticated user
                // Use applicationData.email as the primary check, as the frontend should send it.
                // Add applicationData.applicantEmail for backward compatibility/robustness if needed.
                if (authenticatedUserEmail !== (applicationData.email || applicationData.applicantEmail)) {
                    return res.status(403).send({ message: "Forbidden: You can only submit applications for your own account." });
                }

                // Check if an application from this user already exists and is pending
                const existingApplication = await guideApplicationsCollection.findOne({
                    email: authenticatedUserEmail, // Consistent key for lookup
                    status: 'pending'
                });

                if (existingApplication) {
                    return res.status(400).send({ message: "You already have a pending guide application." });
                }

                // Construct the document to be inserted
                // Start by spreading applicationData, then explicitly override/set canonical fields
                const newApplicationDocument = {
                    ...applicationData, // Spread all fields from the frontend
                    email: authenticatedUserEmail,   // Ensure 'email' is always from authenticated user
                    name: finalApplicantName,        // Ensure 'name' is always from authenticated user (or determined fallback)
                    appliedAt: new Date(),
                    status: 'pending',
                };

                // Clean up redundant/old fields that might come from frontend but are now canonical
                delete newApplicationDocument.applicantEmail; // Remove if frontend sends old key

                const result = await guideApplicationsCollection.insertOne(newApplicationDocument);

                res.status(201).send({
                    message: "Guide application submitted successfully!",
                    insertedId: result.insertedId,
                    application: newApplicationDocument // Send back the actual document inserted
                });

            } catch (error) {
                // THIS IS THE LINE THAT WILL GIVE YOU THE SPECIFIC ERROR IN YOUR SERVER CONSOLE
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

        // Endpoint to get bookings for a specific guide (filtered by status if provided)
        app.get('/bookings/guide/:email', verifyToken, verifyGuide, async (req, res) => {
            try {
                const guideEmail = req.params.email;
                const { status } = req.query; // Extract status from query parameters

                let query = { tourGuideEmail: guideEmail };

                // If a status is provided, add it to the query
                if (status) {
                    query.status = status;
                }

                const result = await bookingsCollection.find(query).toArray();
                res.send(result);
            } catch (error) {
                console.error("Error fetching guide's assigned tours:", error);
                res.status(500).send({ message: "Failed to fetch assigned tours.", error: error.message });
            }
        });


        // Create a new booking with restrcting repeat same booking  if previous is pending)
        app.post('/bookings', verifyToken, async (req, res) => {
            try {
                const bookingData = req.body;
                const userEmail = req.user.email; // Get user email from the verified token

                // ... (Existing validation)
                if (!bookingData.packageId || !bookingData.tourDate || !bookingData.packageName || !bookingData.packagePrice) {
                    return res.status(400).send({ message: "Missing required booking fields (packageId, tourDate, packageName, packagePrice)." });
                }

                // --- NEW LOGIC: Check for existing pending booking for this user and package ---
                const existingPendingBooking = await bookingsCollection.findOne({
                    userEmail: userEmail,
                    packageId: bookingData.packageId,
                    status: 'pending'
                });

                if (existingPendingBooking) {
                    return res.status(409).send({ // Use 409 Conflict status code
                        message: "You already have a pending booking for this package. Please cancel it or wait for its status to change before booking again."
                    });
                }
                // --- END NEW LOGIC ---

                // Add user-specific data from token and set initial status
                const newBooking = {
                    ...bookingData,
                    userEmail: userEmail,
                    userName: req.user.displayName || "Unknown User",
                    userPhoto: req.user.photoURL || null,
                    bookingDate: new Date(),
                    status: 'pending'
                };

                const result = await bookingsCollection.insertOne(newBooking);
                res.status(201).send({ message: "Booking created successfully!", bookingId: result.insertedId });
            } catch (error) {
                console.error("Error creating booking:", error);
                res.status(500).send({ message: "Failed to create booking.", error: error.message });
            }
        });

        // NEW: Endpoint to get a single tour guide by email (PROTECTED)
        app.get('/tour-guides/email/:email', verifyToken, verifyGuide, async (req, res) => {
            try {
                const guideEmail = req.params.email;
                // Ensure the email from the token matches the requested guide's email for security
                if (req.user.email !== guideEmail) {
                    return res.status(403).send({ message: "Forbidden: You can only view your own tour guide profile." });
                }

                const query = { email: guideEmail }; // Query by email
                const guide = await tourGuidesCollection.findOne(query); // Fetch from tourGuidesCollection

                if (!guide) {
                    return res.status(404).send({ message: "Tour guide profile not found." });
                }
                res.send(guide); // Send the full guide profile
            } catch (error) {
                console.error("Error fetching tour guide by email:", error);
                res.status(500).send({ message: "Failed to fetch tour guide profile.", error: error.message });
            }
        });



        // This will allow updating fields like name, photoURL, experience, bio in the tourGuidesCollection
        app.patch('/tour-guides/:email', verifyToken, verifyGuide, async (req, res) => {
            try {
                const guideEmailFromParams = req.params.email;
                const authenticatedUserEmail = req.user.email;
                const updateData = req.body;

                // Authorization check: Ensure the guide updating is the same as the authenticated guide
                if (guideEmailFromParams !== authenticatedUserEmail) {
                    return res.status(403).send({ message: "Forbidden: You can only update your own tour guide profile." });
                }

                const fieldsToUpdate = {};
                if (updateData.name !== undefined) fieldsToUpdate.name = updateData.name;
                if (updateData.photoURL !== undefined) fieldsToUpdate.photoURL = updateData.photoURL;
                if (updateData.experience !== undefined) fieldsToUpdate.experience = updateData.experience;
                if (updateData.bio !== undefined) fieldsToUpdate.bio = updateData.bio;

                if (Object.keys(fieldsToUpdate).length === 0) {
                    return res.status(400).send({ message: "No valid fields provided for update." });
                }

                const query = { email: authenticatedUserEmail }; 
                const updateDoc = { $set: fieldsToUpdate };

                const result = await tourGuidesCollection.updateOne(query, updateDoc); // Update tourGuidesCollection

                if (result.matchedCount === 0) {
                    return res.status(404).send({ message: "Tour guide profile not found." });
                }
                if (result.modifiedCount === 0) {
                    return res.status(200).send({ message: "No changes made to the tour guide profile." });
                }

                res.status(200).send({ message: "Tour guide profile updated successfully!", modifiedCount: result.modifiedCount });

            } catch (error) {
                console.error("Error updating tour guide profile:", error);
                res.status(500).send({ message: "Failed to update tour guide profile.", error: error.message });
            }
        });

        //** */ end point newly added for admin dashboard start here **//
        app.get('/users', verifyToken, verifyAdmin, async (req, res) => {
            try {
                const users = await usersCollection.find({}).toArray();
                res.status(200).send(users);
            } catch (error) {
                console.error("Error fetching all users:", error);
                res.status(500).send({ message: "Failed to fetch users.", error: error.message });
            }
        });

        // admin can delete users with this endpoint // 
        app.delete('/users/:id', verifyToken, verifyAdmin, async (req, res) => {
            try {
                const id = req.params.id;
                // Validate if the ID is a valid MongoDB ObjectId
                if (!ObjectId.isValid(id)) {
                    return res.status(400).send({ message: 'Invalid user ID format' });
                }

                const query = { _id: new ObjectId(id) };
                const result = await usersCollection.deleteOne(query);

                if (result.deletedCount === 0) {
                    return res.status(404).send({ message: 'User not found or already deleted.' });
                }
                res.status(200).send({ message: 'User deleted successfully!', deletedCount: result.deletedCount });

            } catch (error) {
                console.error("Error deleting user:", error);
                res.status(500).send({ message: "Failed to delete user.", error: error.message });
            }
        });

        // Endpoint to add a new tour package (Admin only)
        app.post('/packages', verifyToken, verifyAdmin, async (req, res) => {
            try {
                const packageData = req.body;

                // Basic validation (you can add more robust validation here)
                if (!packageData.tripTitle || !packageData.tourType || !packageData.price || !packageData.description || !packageData.image || !packageData.images || !packageData.tourPlan) {
                    return res.status(400).send({ message: "Missing required package fields." });
                }

                // Ensure price is a number
                packageData.price = parseInt(packageData.price);
                if (isNaN(packageData.price)) {
                    return res.status(400).send({ message: "Price must be a valid number." });
                }

                // Ensure tourGuides are ObjectId's if provided, otherwise initialize as empty array
                // It's crucial to convert string IDs from frontend to ObjectId if you store them as such
                if (packageData.tourGuides && Array.isArray(packageData.tourGuides)) {
                    packageData.tourGuides = packageData.tourGuides.map(id => {
                        try {
                            return new ObjectId(id);
                        } catch (error) {
                            console.warn(`Invalid ObjectId in tourGuides: ${id}`);
                            return null; // Or handle error appropriately
                        }
                    }).filter(id => id !== null); // Remove any nulls from invalid conversions
                } else {
                    packageData.tourGuides = []; // Default to an empty array if not provided or invalid
                }


                // Add a createdAt timestamp
                packageData.createdAt = new Date();

                const result = await packagesCollection.insertOne(packageData);

                res.status(201).send({
                    message: "Tour package added successfully!",
                    insertedId: result.insertedId,
                    package: packageData // Send back the inserted package data
                });

            } catch (error) {
                console.error("Error adding tour package:", error);
                res.status(500).send({ message: "Failed to add tour package.", error: error.message });
            }
        });

        //fetching tour guide for admin add package // 
        // Endpoint to get all tour guides (no status filter)
        app.get('/tour-guides', async (req, res) => {
            try {
                // Fetch all guides from the tourGuidesCollection
                const guides = await tourGuidesCollection.find({}).toArray(); // Removed the status: 'approved' filter
                res.status(200).send(guides);
            } catch (error) {
                console.error("Error fetching tour guides:", error);
                res.status(500).send({ message: "Failed to fetch tour guides.", error: error.message });
            }
        });

        // getting admin profile data // 
        app.get('/users/:email', verifyToken, async (req, res) => {
            try {
                const userEmail = req.params.email;

                // Optional: Ensure the requested email matches the authenticated user's email
                // Or, if an admin can view any user's profile, remove this check or add verifyAdmin
                if (req.user.email !== userEmail) {
                    return res.status(403).send({ message: "Forbidden: You can only view your own profile." });
                }

                const userProfile = await usersCollection.findOne({ email: userEmail });

                if (!userProfile) {
                    return res.status(404).send({ message: "User profile not found." });
                }

                res.status(200).send(userProfile);

            } catch (error) {
                console.error("Error fetching user profile:", error);
                res.status(500).send({ message: "Failed to retrieve user profile.", error: error.message });
            }
        });

        // GET all bookings (for Admin) - PROTECTED by verifyToken and verifyAdmin
        app.get('/bookings/admin', verifyToken, verifyAdmin, async (req, res) => {
            try {
                const bookings = await bookingsCollection.find({}).toArray(); // Fetch all bookings
                res.status(200).send(bookings);
            } catch (error) {
                console.error("Error fetching all bookings for admin:", error);
                res.status(500).send({ message: 'Failed to retrieve all bookings for admin.', error: error.message });
            }
        });

        // PATCH update booking status (for Admin) - PROTECTED by verifyToken and verifyAdmin
        app.patch('/bookings/status/:id', verifyToken, verifyAdmin, async (req, res) => {
            const { id } = req.params;
            const { status } = req.body; // New status (e.g., 'approved', 'rejected', 'cancelled')

            // Add validation for allowed status values to prevent invalid states
            const allowedStatuses = ['approved', 'rejected', 'cancelled'];
            if (!allowedStatuses.includes(status)) {
                return res.status(400).send({ message: 'Invalid status provided. Allowed statuses are: approved, rejected, cancelled.' });
            }

            try {
                const query = { _id: new ObjectId(id) };
                const updateDoc = {
                    $set: {
                        status: status,
                        lastUpdatedAt: new Date() // Optional: record when the status was last updated
                    }
                };

                const result = await bookingsCollection.updateOne(query, updateDoc);

                if (result.matchedCount === 0) {
                    return res.status(404).send({ message: 'Booking not found.' });
                }
                if (result.modifiedCount === 0) {
                    // This case means the booking was found, but its status was already the requested status.
                    return res.status(200).send({ message: 'Booking status already set to the requested value.', updated: false });
                }

                res.status(200).send({ message: 'Booking status updated successfully!', updated: true });
            } catch (error) {
                console.error("Error updating booking status:", error);
                res.status(500).send({ message: 'Failed to update booking status.', error: error.message });
            }
        });

    } finally {
        // Ensures that the client will close when you finish/error
        // await client.close(); // You typically don't close the connection in a running server
    }
}
run().catch(console.dir);


app.listen(port, () => {
    console.log(`TourBD Server is running on port ${port}`);
});