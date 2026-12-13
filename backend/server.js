
const express = require("express");
const cors = require("cors");
require("dotenv").config();

const connectDB = require("./db");

// Import routes
const urlRoutes = require("./routes/urlRoutes");
const summaryRoutes = require("./routes/summaryRoutes");
const youtubeRoutes = require("./routes/youtubeRoutes");
const authRoutes = require("./routes/authRoutes");

// Debug route imports
console.log("URL Routes:", typeof urlRoutes);
console.log("Summary Routes:", typeof summaryRoutes);
console.log("YouTube Routes:", typeof youtubeRoutes);
console.log("Auth Routes:", typeof authRoutes);

const app = express();

// Middleware
app.use(cors());
app.use(express.json({ limit: "1mb" }));

// Validate route imports
if (
  typeof urlRoutes !== "function" ||
  typeof summaryRoutes !== "function" ||
  typeof youtubeRoutes !== "function" ||
  typeof authRoutes !== "function"
) {
  throw new Error("Invalid route import. Check module.exports in route files.");
}

// URL Shortener API
app.use("/api/urls", urlRoutes);
app.use("/api/auth", authRoutes);

// Short URL Redirect
app.use("/", urlRoutes);

// AI Text Summarizer API
app.use("/api/summarize", summaryRoutes);

// YouTube Summarizer API
app.use("/api/youtube", youtubeRoutes);

// Home route
app.get("/", (req, res) => {
  res.json({
    success: true,
    message: "ShortlyAI backend is running!",
  });
});

// Handle unknown routes
app.use((req, res) => {
  res.status(404).json({
    success: false,
    message: "Route not found",
  });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error("Server error:", err.message);

  res.status(500).json({
    success: false,
    message: "Internal server error",
  });
});

// Start server after MongoDB connects
const PORT = process.env.PORT || 5000;

async function startServer() {
  try {
    if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
      throw new Error("JWT_SECRET must be configured with at least 32 characters.");
    }

    await connectDB();

    app.listen(PORT, () => {
      console.log(`ShortlyAI server running at http://localhost:${PORT}`);
      console.log("URL Shortener: POST /api/urls/shorten");
      console.log("URL Redirect: GET /:shortCode");
      console.log("Text Summarizer: POST /api/summarize");
      console.log("YouTube Summarizer: POST /api/youtube/summarize");
      console.log("Authentication: POST /api/auth/signup and /api/auth/login");
    });
  } catch (error) {
    console.error("Failed to start server:", error.message);
    process.exit(1);
  }
}

startServer();
