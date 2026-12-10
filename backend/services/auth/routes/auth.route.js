import { requireService } from "../../../shared/serviceIdentity.js";
import express from "express"
import { login, logOut, updateUserPayment } from "../controllers/auth.controller.js";
import { checkCredits, deductCredits, reserveCredits, releaseCredits } from "../controllers/credits.controller.js";

const router = express.Router()

router.post("/login", login)
router.get("/logout", logOut)
router.post("/update-plan", requireService, updateUserPayment)
router.post("/deduct-credits", requireService, deductCredits)
router.post("/check-credits", requireService, checkCredits)
router.post("/reserve-credits", requireService, reserveCredits)
router.post("/release-credits", requireService, releaseCredits)
export default router