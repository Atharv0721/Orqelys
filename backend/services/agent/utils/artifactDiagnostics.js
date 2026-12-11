const explanations = new Map(Object.entries({
    S3ConfigurationMissing: "A required S3 environment setting is missing.",
    InvalidAccessKeyId: "S3 did not recognize the configured access key.",
    InvalidToken: "The AWS session token is invalid.",
    InvalidSecurity: "Check the AWS credentials and session token.",
    RequestTimeTooSkewed: "Check the clock on the Agent host.",
    InvalidBucketName: "S3 rejected the configured bucket name.",
    ExpiredToken: "The AWS session credentials expired.",
    SignatureDoesNotMatch: "S3 could not validate the request signature.",
    AccessDenied: "S3 denied the requested operation.",
    NoSuchBucket: "S3 could not find the configured bucket.",
    PermanentRedirect: "Verify that the configured region matches the bucket region.",
    AuthorizationHeaderMalformed: "Verify the S3 region and configured signing credentials.",
    ENOTFOUND: "The provider hostname could not be resolved.",
    EAI_AGAIN: "DNS lookup temporarily failed.",
    ECONNRESET: "The provider connection was interrupted.",
    ETIMEDOUT: "The provider connection timed out.",
    ECONNABORTED: "The provider request timed out.",
    TimeoutError: "The provider request timed out.",
    CredentialsProviderError: "The AWS SDK could not resolve credentials.",
    PollinationsKeyMissing: "POLLINATIONS_API_KEY is missing.",
    InvalidImagePrompt: "The prompt model did not return usable text.",
    InvalidImageResponse: "Pollinations did not return a supported image.",
    InvalidArtifactBody: "The renderer did not return a nonempty artifact buffer.",
}));
const safeNames = new Set([...explanations.keys(), "Error", "TypeError", "AbortError", "AxiosError",
    "S3ServiceException", "ArtifactConfigurationError", "ArtifactResponseError",
    "ERR_BAD_REQUEST", "ERR_BAD_RESPONSE", "ERR_NETWORK", "NetworkingError"]);
const settings = new Set(["AWS_REGION", "AWS_BUCKET_NAME", "AWS_ACCESS_KEY_ID", "AWS_SECRET_KEY"]);

export function artifactDiagnostics(stage, provider, error) {
    const status = Number(error?.$metadata?.httpStatusCode ?? error?.response?.status ?? error?.status);
    const rawCode = error?.Code ?? error?.code ?? error?.cause?.code;
    const code = safeNames.has(rawCode) ? rawCode : undefined;
    const errorName = safeNames.has(error?.name) ? error.name : "UnclassifiedError";
    const message = explanations.get(code) ?? explanations.get(errorName) ??
        ({ 401: "The provider rejected authentication.", 402: "The provider reported insufficient balance.",
            403: "The provider denied access.", 429: "The provider rate-limited the request." }[status]) ??
        (status >= 500 && status <= 599 ? "The provider returned a server error." : "The operation failed before a classified response was available.");
    return { stage, provider, errorName, code, status: status >= 400 && status <= 599 ? status : undefined,
        message, ...(code === "S3ConfigurationMissing" && settings.has(error.setting) ? { setting: error.setting } : {}) };
}
