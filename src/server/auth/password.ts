import "server-only";

// Keep the Next.js server boundary while sharing the Node-only implementation
// with standalone scripts such as the database seed.
export { hashPassword, verifyPassword, PASSWORD_MIN_LENGTH, passwordProblems } from "./password-core";
