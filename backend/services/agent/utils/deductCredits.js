import { serviceHeaders } from "../../../shared/serviceIdentity.js";
import axios from "axios"

export const deductCredits = async (userId, agent, operationId) => {
    try {
        const { data } = await axios.post(
            `${process.env.AUTH_SERVICE}/deduct-credits`,
            { userId, agent, operationId }, { headers: serviceHeaders() }
        )

        return data

    } catch (error) {
        const err = new Error(
            error.response?.data?.message ||
            "Unable to process credits."
        )

        err.status = error.response?.status || 500
        err.data = {
            success: false,
            message: err.message
        }

        throw err
    }
}