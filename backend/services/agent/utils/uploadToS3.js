import { PutObjectCommand } from "@aws-sdk/client-s3"
import { s3, artifactBucket } from "../config/s3.js"

export const uploadToS3=async (filename,buffer,contentType)=>{
 if (!Buffer.isBuffer(buffer) || !buffer.length) {
    throw Object.assign(new Error("Invalid artifact body"), { code: "InvalidArtifactBody" });
 }
 await s3.send(
    new PutObjectCommand({
        Bucket:artifactBucket(),
        Body:buffer,
        Key:filename,
        ContentType:contentType
    })

 )

 return filename
}