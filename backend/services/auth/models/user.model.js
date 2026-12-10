import mongoose from "mongoose";

const userSchema=new mongoose.Schema({
    firebaseUid:{
        type:String,
        unique:true
    },
    name:String,
    email:String,
    avatar:String,
    plan:{
        type:String,
        default:"free"
    },
    credits:{
        type:Number,
        default:100
    },
    totalCredits:{
        type:Number,
        default:100
    },
    creditRevision: { type: Number, default: 0 },
    creditReservations: {
        type: [new mongoose.Schema({ operationId: String, cost: Number, expiresAt: Date }, { _id: false })],
        select: false
    },
    debitOperations: { type: [String], select: false },
    grantedOrders: { type: [String], select: false },
    planExpiresAt:Date

},{
    timestamps:true
})

const User=mongoose.model("User",userSchema)
export default User