
export default {
  async fetch(request, env) {
    const cors = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    };

    const url = new URL(request.url);

    if (url.pathname !== "/api/generate") {
      return env.ASSETS.fetch(request);
    }

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: cors });
    }

    if (request.method !== "POST") {
      return Response.json(
        { error: "POST requests only" },
        { status: 405, headers: cors }
      );
    }

    try {
      if (!env.AI) {
        throw new Error("AI binding is missing. Check wrangler.jsonc.");
      }

      const { prompt } = await request.json();

      if (typeof prompt !== "string" || !prompt.trim()) {
        return Response.json(
          { error: "Please enter a website description." },
          { status: 400, headers: cors }
        );
      }

      if (prompt.length > 4000) {
        return Response.json(
          { error: "Prompt is too long." },
          { status: 400, headers: cors }
        );
      }

      const result = await env.AI.run(
       "@cf/meta/llama-3.1-8b-instruct-fast",
        {
          messages: [
            {
              role: "system",
              content: "You are NOVENT AI. Generate a complete, professional, responsive website using HTML, CSS and JavaScript. Return only complete HTML code. Include all CSS and JavaScript inside the HTML."
            },
            {
              role: "user",
              content: "Build this website: " + prompt
            }
          ]
        }
      );

      if (!result || !result.response) {
        throw new Error("AI returned an empty response.");
      }

      return Response.json(
        {
          success: true,
          website: result.response
        },
        { headers: cors }
      );

    } catch (error) {
      console.error("NOVENT AI ERROR:", error);

      return Response.json(
        {
          success: false,
          error: error.message || "Unknown AI error"
        },
        { status: 500, headers: cors }
      );
    }
  }
};
