export const getCurrentUser=async (req,res) => {
    try {
        return res.status(200).json({...req.user, _id:req.user.userId})
    } catch (error) {
        return res.status(500).json({message:`get current user error ${error}`})
    }
}