import { QdrantVectorStore } from "@langchain/qdrant";
import { embeddings } from "./embeddings.js";
import axios from "axios";
import dotenv from "dotenv";

dotenv.config();

const getConfig = (collectionName) => ({
    url: process.env.QDRANT_URL,
    apiKey: process.env.QDRANT_API_KEY,
    collectionName
});

export const getCollectionName = (userId, conversationId) => {
    if (!userId || !conversationId) {
        throw new Error("Missing user or conversation ID");
    }

    const prefix = process.env.QDRANT_COLLECTION_PREFIX?.trim();
    const name = `pdf-${userId}-${conversationId}`;
    return prefix ? `${prefix}-${name}` : name;
};

export const vectorStore = async (docs, collectionName) => {
    return await QdrantVectorStore.fromDocuments(
        docs,
        embeddings,
        getConfig(collectionName)
    );
};

export const getExistingVectorStore = async (collectionName) => {
    return await QdrantVectorStore.fromExistingCollection(
        embeddings,
        getConfig(collectionName)
    );
};

export const collectionExists = async (collectionName) => {
    try {
        await axios.get(
            `${process.env.QDRANT_URL.replace(/\/$/, "")}/collections/${encodeURIComponent(collectionName)}`,
            {
                headers: {
                    "api-key": process.env.QDRANT_API_KEY
                },
                timeout: 10000
            }
        );

        return true;
    } catch (error) {
        if (error.response?.status === 404) {
            return false;
        }

        throw error;
    }
};