const jwt = require('jsonwebtoken');
require('dotenv').config(); // Make sure to load environment variables

const verifyToken = (req, res, next) => {
    // Get the token from the Authorization header
    const authHeader = req.headers.authorization;

    if (!authHeader) {
        return res.status(401).send({ message: 'Unauthorized Access - No token provided' });
    }

    // Expected format: "Bearer TOKEN"
    const token = authHeader.split(' ')[1];

    if (!token) {
        return res.status(401).send({ message: 'Unauthorized Access - Token format invalid' });
    }

    // Verify the token
    jwt.verify(token, process.env.ACCESS_TOKEN_SECRET, (err, decoded) => {
        if (err) {
            console.error("Token verification error:", err);
            // Handle specific JWT errors like TokenExpiredError, JsonWebTokenError
            if (err.name === 'TokenExpiredError') {
                return res.status(403).send({ message: 'Forbidden Access - Token expired' });
            }
            return res.status(403).send({ message: 'Forbidden Access - Invalid token' });
        }
        
        // If verification is successful, attach the decoded user info to the request
        req.user = decoded; // decoded will contain { email: "user@example.com", iat: ..., exp: ... }
        next(); // Proceed to the next middleware or route handler
    });
};

module.exports = verifyToken;