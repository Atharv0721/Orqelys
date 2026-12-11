import { S3Client } from "@aws-sdk/client-s3";

function requiredSetting(name) {
    const value = process.env[name]?.trim();
    if (!value) {
        throw Object.assign(new Error("Required S3 configuration is missing"), {
            name: "ArtifactConfigurationError", code: "S3ConfigurationMissing", setting: name,
        });
    }
    return value;
}

export const artifactBucket = () => requiredSetting("AWS_BUCKET_NAME");

export const s3 = new S3Client({
    region: async () => requiredSetting("AWS_REGION"),
    credentials: async () => ({
        accessKeyId: requiredSetting("AWS_ACCESS_KEY_ID"),
        secretAccessKey: requiredSetting("AWS_SECRET_KEY"),
        sessionToken: process.env.AWS_SESSION_TOKEN?.trim() || undefined,
    }),
});
