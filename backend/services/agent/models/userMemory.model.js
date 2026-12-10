import mongoose from "mongoose"

const userMemorySchema = new mongoose.Schema({

    userId: {
        type: String,
        required: true,
        unique: true
    },

    memories: [{
        key: {
            type: String,
            required: true
        },

        value: {
            type: String,
            required: true
        },

        updatedAt: {
            type: Date,
            default: Date.now
        }
    }]

}, {
    timestamps: true
})

const UserMemory = mongoose.model(
    "UserMemory",
    userMemorySchema
)

export default UserMemory