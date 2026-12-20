const { S3Client } = require("@aws-sdk/client-s3");

// The SDK reads credentials from its standard provider chain.
module.exports = new S3Client({ region: process.env.AWS_REGION });
