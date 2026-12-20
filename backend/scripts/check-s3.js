const { randomUUID } = require("node:crypto");
const { PutObjectCommand, GetObjectCommand, DeleteObjectCommand } = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");
const s3 = require("../config/s3");

async function checkS3() {
    const image = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");
    const target = { Bucket: process.env.AWS_S3_BUCKET, Key: "posts/check-" + randomUUID() + ".png" };
    console.log("Temporary key:", target.Key);
    await s3.send(new PutObjectCommand({
        ...target, Body: image, ContentType: "image/png", IfNoneMatch: "*"
    }));
    console.log("Upload succeeded");
    let url;
    try {
        url = await getSignedUrl(s3, new GetObjectCommand(target), { expiresIn: 120 });
        const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
        if (!response.ok || !image.equals(Buffer.from(await response.arrayBuffer()))) {
            throw new Error("Download failed");
        }
        console.log("Signed download matched", image.length, "bytes");
    } finally {
        const result = await s3.send(new DeleteObjectCommand(target));
        console.log("Delete HTTP status:", result.$metadata.httpStatusCode);
    }
    const retry = await fetch(url, { signal: AbortSignal.timeout(15000) });
    await retry.body?.cancel();
    console.log("Read after delete HTTP status:", retry.status);
    if (![403, 404].includes(retry.status)) throw new Error("Unexpected read after delete");
}

checkS3().catch(error => {
    console.error("S3 check failed:", error.name, error.code || error.cause?.code, error.$metadata?.httpStatusCode);
    process.exitCode = 1;
});
