const jwt = require("jsonwebtoken");

function requireAuth(req, res, next) {
  const authorization = req.get("authorization");
  const credentials = authorization ? authorization.split(/\s+/) : [];
  const [scheme, token] = credentials;

  if (credentials.length !== 2 || scheme !== "Bearer" || !token) {
    return res.status(401).json({
      success: false,
      message: "Authentication required",
    });
  }

  try {
    const payload = jwt.verify(token, process.env.JWT_SECRET);

    if (typeof payload !== "object" || typeof payload.sub !== "string") {
      throw new Error("Invalid token payload");
    }

    req.userId = payload.sub;
    return next();
  } catch {
    return res.status(401).json({
      success: false,
      message: "Invalid or expired token",
    });
  }
}

module.exports = requireAuth;
