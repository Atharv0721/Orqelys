import mongoose from "mongoose";

export default async function connectDb() {
  try {
    await mongoose.connect(process.env.MONGODB_URI);
    console.log("automation db connected");
  } catch (error) {
    throw new Error("Automation database unavailable", { cause: error });
  }
}
