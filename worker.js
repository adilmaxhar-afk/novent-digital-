
export default {
  async fetch(request, env) {
    const corsHeaders = {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type"
    };

    if (request.method === "OPTIONS") {
      return new Response(null, { headers: corsHeaders });
    }

    const url = new URL(request.url);

    if (url.pathname !== "/api/generate") {
      return new Response("NOVENT AI Backend Online 🚀");
    }

    if (request.method !== "POST") {
      return Response.json(
        { error: "POST requests only" },
        { status: 405, headers: corsHeaders }
      );
    }

    try {
      const { prompt } = await request.json();

      if (!prompt || typeof prompt !== "string") {
        return Response.json(
          { error: "Please enter a website description." },
          { status: 400, headers: corsHeaders }
        );
      }

      if (prompt.length > 4000) {
        return Response.json(
          { error: "Prompt is too long." },
          { status: 400, headers: corsHeaders }
        );
      }

      const result = await env.AI.run(
        "@cf/meta/llama-3.1-8b-instruct",
        {
          messages: [
            {
              role: "system",
              content: `You are NOVENT AI, a professional website generator.
Generate complete, responsive HTML websites using HTML, CSS and JavaScript.
Return ONLY the complete HTML code.
Do not use Markdown code fences.
Make websites modern, professional and mobile-friendly.
Include CSS and JavaScript inside the HTML file.`
            },
            {
              role: "user",
              content: `Build this website: ${prompt}`
            }
          ]
        }
      );

      return Response.json(
        {
          success: true,
          website: result.response
        },
        { headers: corsHeaders }
      );

    } catch (error) {
      return Response.json(
        {
          success: false,
          error: "NOVENT AI encountered an error."
        },
        { status: 500, headers: corsHeaders }
      );
    }
  }
};
