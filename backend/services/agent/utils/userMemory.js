import UserMemory from "../models/userMemory.model.js"

// Retrieve all saved memories of a user
export const getUserMemory = async (userId) => {
    const userMemory = await UserMemory.findOne({
        userId
    }).lean()

    return userMemory?.memories || []
}


// Save or update a memory
export const saveUserMemory = async (userId, key, value) => {

    if (!userId || !key || !value) {
        return
    }

    key = key.trim().toLowerCase()
    value = value.trim()

    if (!key || !value || key.length > 100 || value.length > 1000) {
        return
    }

    await UserMemory.updateOne(
        { userId },
        {
            $setOnInsert: {
                userId,
                memories: []
            }
        },
        { upsert: true }
    )

    const result = await UserMemory.updateOne(
        {
            userId,
            "memories.key": key
        },
        {
            $set: {
                "memories.$.value": value,
                "memories.$.updatedAt": new Date()
            }
        }
    )

    if (result.matchedCount === 0) {
        await UserMemory.updateOne(
            {
                userId,
                "memories.key": { $ne: key }
            },
            {
                $push: {
                    memories: {
                        key,
                        value,
                        updatedAt: new Date()
                    }
                }
            }
        )
    }
}


// Delete a specific memory
export const deleteUserMemory = async (userId, key) => {

    await UserMemory.updateOne(
        { userId },
        {
            $pull: {
                memories: {
                    key: key.trim().toLowerCase()
                }
            }
        }
    )
}


// Delete all saved memories of a user
export const clearUserMemory = async (userId) => {

    await UserMemory.deleteOne({ userId })
}