// Supabase Edge Function: ibadah-api
// Deploy via: supabase functions deploy ibadah-api
// Set secret: supabase secrets set USTADZAH_REG_CODE=KODE_RAHASIA_ANDA

import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const SHOLAT_CUTOFFS: Record<string, { hour: number; minute: number }> = {
  subuh: { hour: 10, minute: 0 },
  dhuha: { hour: 11, minute: 30 },
  dzuhur: { hour: 16, minute: 0 },
  ashar: { hour: 19, minute: 30 },
  maghrib: { hour: 21, minute: 30 },
  isya: { hour: 23, minute: 59 },
  tahajud: { hour: 5, minute: 0 },
};

function getWibParts(date = new Date()) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
  const parts = Object.fromEntries(
    formatter.formatToParts(date).map((p) => [p.type, p.value])
  );
  return {
    tanggal: `${parts.year}-${parts.month}-${parts.day}`,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
    iso: date.toISOString(),
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const regCodeSecret = Deno.env.get("USTADZAH_REG_CODE") ?? "";

    const admin = createClient(supabaseUrl, serviceKey);
    const { action, payload } = await req.json();

    if (action === "register_ustadzah") {
      const { nama, email, password, regCode } = payload;
      if (!regCodeSecret || regCode !== regCodeSecret) {
        return new Response(
          JSON.stringify({ error: "Kode Pendaftaran Ustadzah tidak valid." }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: userData, error: authError } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { nama, role: "ustadzah" },
      });

      if (authError || !userData.user) {
        return new Response(
          JSON.stringify({ error: authError?.message ?? "Gagal mendaftar akun ustadzah." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      await admin.from("ustadzah_accounts").insert({
        id: userData.user.id,
        nama,
        email,
      });

      return new Response(
        JSON.stringify({ ok: true, id: userData.user.id }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (action === "server_time_wib") {
      return new Response(
        JSON.stringify(getWibParts()),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({ error: "Action tidak dikenali" }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({ error: err instanceof Error ? err.message : "Terjadi kesalahan server" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
