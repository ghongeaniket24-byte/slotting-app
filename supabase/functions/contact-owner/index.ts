// Contact-owner form handler.
//
// HOW TO DEPLOY (manual, one-time -- no Supabase CLI session available in
// the environment that wrote this file):
//   1. Supabase Dashboard -> Edge Functions -> Create a new function named
//      "contact-owner" -> paste this file's contents -> Deploy.
//   2. Add RESEND_API_KEY as a function secret (same Resend API key value
//      already used for Auth's custom SMTP -- entered again here, Edge
//      Functions don't share the Auth SMTP config).
//   3. Open this function's settings and turn OFF "Enforce JWT
//      Verification". This form is submitted by anonymous visitors; the
//      default JWT check can reject the request before this code runs.
//
// Resend's sandbox sender (onboarding@resend.dev) can only deliver to the
// Resend account owner's own verified email, so OWNER_EMAIL below can't be
// dynamic -- swap in a verified domain sender later if this needs to
// notify someone else.

const OWNER_EMAIL = "ghongeaniket24@gmail.com";
const FROM_EMAIL = "onboarding@resend.dev";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const { name, email, message } = await req.json();

    if (
      !name || !email || !message ||
      String(name).length > 200 || String(email).length > 200 || String(message).length > 2000
    ) {
      return new Response(JSON.stringify({ error: "Missing or oversized fields" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
    if (!RESEND_API_KEY) {
      return new Response(JSON.stringify({ error: "Server misconfiguration" }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const resendResp = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${RESEND_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: FROM_EMAIL,
        to: OWNER_EMAIL,
        reply_to: email,
        subject: `Contact form: ${name}`,
        text: `Name: ${name}\nEmail: ${email}\n\n${message}`,
      }),
    });

    if (!resendResp.ok) {
      const errText = await resendResp.text();
      return new Response(JSON.stringify({ error: "Failed to send email", details: errText }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: "Invalid request", details: String(err) }), {
      status: 400,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
