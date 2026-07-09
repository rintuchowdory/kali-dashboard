import { useEffect, useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
} from "recharts";

// Uses the ANON key only — safe in frontend code as long as RLS on
// system_metrics restricts writes to the service_role (see supabase/schema.sql).
const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_ANON_KEY
);

const MAX_POINTS = 60; // ~5 min of history at a 5s push interval

export default function MetricsPanel() {
  const [history, setHistory] = useState([]);
  const [latest, setLatest] = useState(null);
  const [connected, setConnected] = useState(false);
  const bootstrapped = useRef(false);

  useEffect(() => {
    if (bootstrapped.current) return;
    bootstrapped.current = true;

    (async () => {
      const { data, error } = await supabase
        .from("system_metrics")
        .select("*")
        .order("recorded_at", { ascending: false })
        .limit(MAX_POINTS);

      if (!error && data) {
        const ordered = [...data].reverse();
        setHistory(ordered);
        setLatest(ordered[ordered.length - 1] ?? null);
      }
    })();

    const channel = supabase
      .channel("system_metrics_stream")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "system_metrics" },
        (payload) => {
          const row = payload.new;
          setLatest(row);
          setHistory((prev) => {
            const next = [...prev, row];
            return next.length > MAX_POINTS
              ? next.slice(next.length - MAX_POINTS)
              : next;
          });
        }
      )
      .subscribe((status) => setConnected(status === "SUBSCRIBED"));

    return () => supabase.removeChannel(channel);
  }, []);

  const isStale =
    latest !== null && Date.now() - new Date(latest.recorded_at).getTime() > 30_000;
  const live = connected && !isStale;

  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(4,1fr)", gap: 16, marginBottom: 24 }}>
      <MetricStat icon="⚙️" label="CPU" value={fmt(latest?.cpu_percent)} unit="%" color="#00ff88" live={live} />
      <MetricStat icon="🧠" label="Memory" value={fmt(latest?.mem_percent)} unit="%" color="#00ccff" live={live} />
      <MetricStat icon="💾" label="Disk" value={fmt(latest?.disk_percent)} unit="%" color="#ffcc00" live={live} />
      <MetricStat icon="🌡️" label="Temp" value={fmt(latest?.temp_celsius)} unit="°C" color="#ff6600" live={live} />

      <div style={{
        gridColumn: "1 / -1",
        background: "rgba(0,0,0,0.6)", backdropFilter: "blur(12px)",
        border: "1px solid rgba(255,255,255,0.06)", borderRadius: 12, padding: 24,
      }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
          <div style={{ color: "#00ff88", fontSize: 11, letterSpacing: 3, textTransform: "uppercase" }}>
            CPU History — {latest?.hostname ?? "system"}
          </div>
          <span style={{
            fontSize: 10, padding: "3px 10px", borderRadius: 20,
            background: live ? "rgba(0,255,136,0.1)" : "rgba(255,0,85,0.1)",
            color: live ? "#00ff88" : "#ff0055",
            border: `1px solid ${live ? "#00ff8844" : "#ff005544"}`,
          }}>
            {live ? "● live" : "● offline"}
          </span>
        </div>

        <ResponsiveContainer width="100%" height={200}>
          <AreaChart data={history}>
            <defs>
              <linearGradient id="cpuGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#00ff88" stopOpacity={0.35} />
                <stop offset="100%" stopColor="#00ff88" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" />
            <XAxis
              dataKey="recorded_at"
              tickFormatter={(v) => new Date(v).toLocaleTimeString()}
              stroke="#555" fontSize={10}
            />
            <YAxis domain={[0, 100]} stroke="#555" fontSize={10} />
            <Tooltip
              labelFormatter={(v) => new Date(v).toLocaleTimeString()}
              contentStyle={{ background: "#0a0a0a", border: "1px solid #00ff8844", fontFamily: "monospace", fontSize: 12 }}
            />
            <Area type="monotone" dataKey="cpu_percent" stroke="#00ff88" fill="url(#cpuGrad)" name="CPU %" />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function fmt(v) {
  return v === undefined || v === null ? "—" : Number(v).toFixed(1);
}

function MetricStat({ icon, label, value, unit, color, live }) {
  const [hovered, setHovered] = useState(false);
  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        background: hovered ? `${color}14` : "rgba(0,0,0,0.5)",
        backdropFilter: "blur(16px)",
        border: `1px solid ${hovered ? color : "rgba(255,255,255,0.06)"}`,
        borderRadius: 12, padding: "20px 24px", transition: "all 0.3s ease",
        boxShadow: hovered ? `0 0 30px ${color}22` : "none",
        opacity: live ? 1 : 0.6,
      }}
    >
      <div style={{ fontSize: 24, marginBottom: 8 }}>{icon}</div>
      <div style={{ color: "#555", fontSize: 11, letterSpacing: 2, textTransform: "uppercase", marginBottom: 4 }}>
        {label}
      </div>
      <div style={{ color, fontSize: 22, fontWeight: 700, fontFamily: "monospace" }}>
        {value}
        <span style={{ fontSize: 13, color: "#555" }}>{unit}</span>
      </div>
    </div>
  );
}
