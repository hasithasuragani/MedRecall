import { v4 as uuidv4 } from "uuid";
import { requestContext } from "../config/logger.js";

export function requestIdMiddleware(req, res, next) {
  const requestId = req.header("X-Request-ID") || uuidv4();
  res.setHeader("X-Request-ID", requestId);
  requestContext.run({ requestId }, () => next());
}
