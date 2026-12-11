import { AnimatePresence, motion } from "motion/react";
import { Crown, X } from "lucide-react";
import { useDispatch, useSelector } from "react-redux";
import { createOrder } from "../features/createOrder";
import { verifyPayment } from "../features/verifyPayment";
import { OrqelysLogo } from "./OrqelysBrand";
import getCurrentUser from "../features/getCurrentUser";
import { setUserdata } from "../redux/userSlice";

function BillingDrawer({ open, onClose }) {
  const { userData } = useSelector((state) => state.user);
  const dispatch = useDispatch();

  const handleUpgrade = async (plan) => {
    try {
      const data = await createOrder(plan);
      const options = {
        key: import.meta.env.VITE_RAZORPAY_KEY_ID,
        amount: data?.order?.amount,
        currency: data?.order?.currency,
        name: "Orqelys",
        description: `${data?.plan?.name} Plan`,
        order_id: data?.order?.id,
        handler: async (response) => {
          try {
            await verifyPayment(response);
            const currentUser = await getCurrentUser();
            if (currentUser) dispatch(setUserdata(currentUser));
          } catch (error) {
            console.log(error);
          }
        },
        theme: {
          color: "#7C3AED",
        },
      };

      const razorpay = new window.Razorpay(options);
      razorpay.open();
    } catch (error) {
      console.log(error);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.55 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-black z-40"
          />
          <motion.div
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ duration: 0.25 }}
            className="orq-viewport-layer orq-billing-panel fixed right-0 z-50 w-[380px] max-w-[92vw] bg-[var(--orq-bg-elevated)] border-l border-[var(--orq-border)] shadow-2xl flex flex-col"
          >
            <div className="flex shrink-0 items-center justify-between p-5 border-b border-[var(--orq-border-subtle)]">
              <div className="flex items-center gap-2.5">
                <OrqelysLogo size={26} />
                <div>
                  <div className="text-[var(--orq-text)] text-base font-semibold">
                    Billing & Credits
                  </div>
                  <div className="text-[var(--orq-text-muted)] text-xs">
                    Orqelys Plans
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close billing drawer"
                className="w-9 h-9 rounded-lg bg-[var(--orq-surface-muted)] hover:bg-[var(--orq-surface-hover)] flex items-center justify-center cursor-pointer border border-[var(--orq-border-subtle)]"
              >
                <X size={18} className="text-[var(--orq-text-secondary)]" />
              </button>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">
            <div className="p-5">
              <div className="rounded-xl orq-surface border p-4">
                <div className="flex justify-between items-center">
                  <div>
                    <p className="text-[var(--orq-text-muted)] text-xs uppercase tracking-wider font-medium">
                      Current Plan
                    </p>
                    <h3 className="text-[var(--orq-text)] text-xl font-bold capitalize mt-0.5">
                      {userData?.plan || "free"}
                    </h3>
                  </div>
                  <Crown className="text-amber-400" />
                </div>

                <div className="mt-5">
                  <div className="flex justify-between text-xs text-[var(--orq-text-muted)] mb-2">
                    <span>Available Credits</span>
                    <span className="font-medium text-[var(--orq-text)]">
                      {userData?.credits || 0} / {userData?.totalCredits || 100}
                    </span>
                  </div>

                  <div className="h-2 rounded-full bg-[var(--orq-surface-muted)] overflow-hidden">
                    <div
                      className="h-full bg-gradient-to-r from-violet-600 via-blue-500 to-cyan-400 transition-all duration-500"
                      style={{
                        width: `${Math.min(
                          100,
                          ((userData?.credits || 0) /
                            (userData?.totalCredits || 1)) *
                            100
                        )}%`,
                      }}
                    />
                  </div>
                </div>
              </div>
            </div>

            <div className="px-5 pb-5 space-y-4">
              <div className="rounded-xl orq-surface border p-4">
                <h3 className="text-[var(--orq-text)] font-semibold">
                  Starter Plan
                </h3>
                <p className="text-violet-500 dark:text-violet-400 text-2xl font-bold mt-2">
                  ₹199
                </p>
                <p className="text-[var(--orq-text-muted)] text-sm mt-1">
                  500 Credits
                </p>
                <button
                  type="button"
                  className="mt-4 w-full rounded-xl orq-gradient-btn py-2.5 text-sm font-medium cursor-pointer border-none"
                  onClick={() => handleUpgrade("starter")}
                >
                  Upgrade to Starter
                </button>
              </div>
              <div className="rounded-xl orq-surface border p-4">
                <h3 className="text-[var(--orq-text)] font-semibold">
                  Pro Plan
                </h3>
                <p className="text-violet-500 dark:text-cyan-400 text-2xl font-bold mt-2">
                  ₹499
                </p>
                <p className="text-[var(--orq-text-muted)] text-sm mt-1">
                  1000 Credits
                </p>
                <button
                  type="button"
                  className="mt-4 w-full rounded-xl orq-gradient-btn py-2.5 text-sm font-medium cursor-pointer border-none"
                  onClick={() => handleUpgrade("pro")}
                >
                  Upgrade to Pro
                </button>
              </div>
            </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}

export default BillingDrawer;
