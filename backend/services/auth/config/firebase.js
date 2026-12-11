import { readFileSync } from "node:fs";
import { applicationDefault, cert, initializeApp } from "firebase-admin/app";

const useApplicationDefault = process.env.NODE_ENV === "production" ||
  Boolean(process.env.GOOGLE_APPLICATION_CREDENTIALS);
const credential = useApplicationDefault
  ? applicationDefault()
  : cert(JSON.parse(readFileSync(new URL("../serviceAccountKey.json", import.meta.url), "utf8")));

export const app = initializeApp({ credential });
