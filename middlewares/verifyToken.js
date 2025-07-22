const jwt = require('jsonwebtoken');
require('dotenv').config(); 

const verifyToken = (req, res, next) => {

    const authHeader = req.headers.authorization;

    if (!authHeader) {
        return res.status(401).send({ message: 'Unauthorized Access - No token provided' });
    }


    const token = authHeader.split(' ')[1];

    if (!token) {
        return res.status(401).send({ message: 'Unauthorized Access - Token format invalid' });
    }


    jwt.verify(token, process.env.ACCESS_TOKEN_SECRET, (err, decoded) => {
        if (err) {
            console.error("Token verification error:", err);

            if (err.name === 'TokenExpiredError') {
                return res.status(403).send({ message: 'Forbidden Access - Token expired' });
            }
            return res.status(403).send({ message: 'Forbidden Access - Invalid token' });
        }
        
        req.user = decoded; 
        next(); 
    });
};

module.exports = verifyToken;