import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { s3 } from "../config/s3.js";
import { GetObjectCommand, HeadObjectCommand } from "@aws-sdk/client-s3";

export const getFromS3=async (filename,expiresIn=600,attachment=false)=>{
  return await getSignedUrl(
    s3,
    new GetObjectCommand({
        Bucket:process.env.AWS_BUCKET_NAME,
        Key:filename,
        ...(attachment ? { ResponseContentDisposition: `attachment; filename="${filename}"` } : {})
    }
    ),
    {expiresIn}
  )
}
export async function signWorkflowDocument(key, previousUrl) {
  if (!/^(?:pdf-(?:\d+|[a-f0-9-]{36})\.pdf|ppt-(?:\d+|[a-f0-9-]{36})\.pptx)$/.test(key)) {
    return null;
  }
  const url = await getFromS3(key, 120, true);
  if (previousUrl) {
    const previous = new URL(previousUrl);
    const current = new URL(url);
    if (previous.origin !== current.origin || previous.pathname !== current.pathname) return null;
  }
  const metadata = await s3.send(new HeadObjectCommand({ Bucket: process.env.AWS_BUCKET_NAME, Key: key }));
  return metadata.ContentLength > 0 ? url : null;
}
