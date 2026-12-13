
const express = require("express");
const Groq = require("groq-sdk");
const requireAuth = require("../middleware/requireAuth");

const router = express.Router();

const groq = new Groq({
  apiKey: process.env.GROQ_API_KEY,
});

// 1. Extract YouTube video ID
function getYouTubeVideoId(videoUrl) {
  try {
    const url = new URL(videoUrl);
    let videoId = null;

    if (url.hostname === "youtu.be") {
      videoId = url.pathname.slice(1);
    } else if (
      ["youtube.com", "www.youtube.com", "m.youtube.com"].includes(
        url.hostname
      )
    ) {
      if (url.pathname === "/watch") {
        videoId = url.searchParams.get("v");
      } else {
        const match = url.pathname.match(
          /^\/(shorts|embed|live)\/([^/]+)/
        );
        if (match) videoId = match[2];
      }
    }

    return /^[a-zA-Z0-9_-]{11}$/.test(videoId || "")
      ? videoId
      : null;
  } catch {
    return null;
  }
}

// 2. Convert transcript into plain text
function normalizeTranscript(content) {
  if (typeof content === "string") {
    return content.trim();
  }

  if (Array.isArray(content)) {
    return content
      .map((item) =>
        typeof item === "string" ? item : item.text || ""
      )
      .filter(Boolean)
      .join(" ")
      .trim();
  }

  return "";
}

// 3. Get transcript from Supadata
async function getTranscript(videoUrl) {
  const response = await fetch(
    `https://api.supadata.ai/v1/transcript?url=${encodeURIComponent(videoUrl)}&text=true&mode=auto`,
    {
      headers: {
        "x-api-key": process.env.SUPADATA_API_KEY,
      },
      signal: AbortSignal.timeout(60000),
    }
  );

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      data.message || data.error || "Supadata transcript request failed"
    );
  }

  // Handle asynchronous transcript processing
  if (response.status === 202 && data.jobId) {
    for (let attempt = 0; attempt < 30; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 2000));

      const jobResponse = await fetch(
        `https://api.supadata.ai/v1/transcript/${data.jobId}`,
        {
          headers: {
            "x-api-key": process.env.SUPADATA_API_KEY,
          },
          signal: AbortSignal.timeout(15000),
        }
      );

      const jobData = await jobResponse.json();

      if (!jobResponse.ok) {
        throw new Error(
          jobData.message || "Transcript job failed"
        );
      }

      if (jobData.status === "failed") {
        throw new Error("Supadata could not generate the transcript");
      }

      if (
        jobData.status === "completed" ||
        jobData.content
      ) {
        return normalizeTranscript(
          jobData.content ??
          jobData.result?.content ??
          jobData.result
        );
      }
    }

    throw new Error("Transcript processing timed out");
  }

  return normalizeTranscript(data.content);
}

// 4. Generate summary using Groq
async function generateSummary(transcript) {
  const completion = await groq.chat.completions.create({
    model: "openai/gpt-oss-120b",
    messages: [
      {
        role: "system",
        content: `You are an expert YouTube video summarizer.

Return ONLY valid JSON in this structure:

{
  "summary": "Video summary",
  "keyPoints": ["Point 1", "Point 2"],
  "takeaways": ["Takeaway 1", "Takeaway 2"]
}

Do not use markdown or code fences.`,
      },
      {
        role: "user",
        content: `Summarize this video transcript:\n\n${transcript}`,
      },
    ],
    temperature: 0.3,
  });

  const result = completion.choices[0]?.message?.content;

  if (!result) {
    throw new Error("Groq returned an empty response");
  }

  // Handle accidental markdown fences
  const cleanedResult = result
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  return JSON.parse(cleanedResult);
}

// 5. YouTube summarization API
router.post("/summarize", requireAuth, async (req, res) => {
  try {
    const { videoUrl } = req.body;

    if (!videoUrl || typeof videoUrl !== "string") {
      return res.status(400).json({
        success: false,
        message: "Please provide a YouTube video URL",
      });
    }

    const videoId = getYouTubeVideoId(videoUrl);

    if (!videoId) {
      return res.status(400).json({
        success: false,
        message: "Invalid YouTube URL",
      });
    }

    if (
      !process.env.SUPADATA_API_KEY ||
      !process.env.GROQ_API_KEY
    ) {
      return res.status(500).json({
        success: false,
        message: "API keys are not configured",
      });
    }

    console.log("Extracting transcript for:", videoId);

    const transcript = await getTranscript(videoUrl);

    if (!transcript) {
      return res.status(422).json({
        success: false,
        message: "No transcript found for this video",
      });
    }

    if (transcript.length > 30000) {
      return res.status(413).json({
        success: false,
        message: "Transcript is too long. Try a shorter video.",
      });
    }

    console.log("Transcript extracted. Generating summary...");

    const result = await generateSummary(transcript);

    return res.status(200).json({
      success: true,
      videoId,
      transcriptLength: transcript.length,
      summary: result.summary,
      keyPoints: result.keyPoints,
      takeaways: result.takeaways,
    });

  } catch (error) {
    console.error("YouTube summarization error:", error.message);

    return res.status(500).json({
      success: false,
      message: "Unable to summarize this video",
      error: error.message,
    });
  }
});

module.exports = router;
