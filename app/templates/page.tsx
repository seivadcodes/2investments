"use client";

import React, { useState, useMemo, useEffect, useRef } from "react";

type Experience = {
  id: string;
  role: string;
  company: string;
  location: string;
  period: string;
  points: string[];
};

type Education = {
  id: string;
  school: string;
  degree: string;
  period: string;
  note: string;
};

type Project = {
  id: string;
  name: string;
  link?: string;
  detail: string;
};

type Certification = {
  id: string;
  name: string;
  year: string;
};

type Language = {
  id: string;
  name: string;
  level: string;
};

type SectionKey = "summary" | "experience" | "projects" | "education" | "certifications";

type ResumeData = {
  name: string;
  title: string;
  summary: string;
  email: string;
  phone: string;
  location: string;
  linkedin: string;
  website: string;
  skills: string[];
  experience: Experience[];
  education: Education[];
  projects: Project[];
  certifications: Certification[];
  languages: Language[];
  coverLetter: {
    recipientName: string;
    recipientTitle: string;
    companyName: string;
    body: string;
  };
};

type LayoutSettings = {
  template: string;
  colorName: string;
  fontName: string;
  fontSize: "sm" | "md" | "lg";
  lineHeight: "tight" | "normal" | "relaxed";
  pagePadding: "compact" | "standard" | "airy";
  showPhotoInitials: boolean;
  sectionOrder: SectionKey[];
};

type SavedProfile = {
  id: string;
  profileName: string;
  updatedAt: string;
  data: ResumeData;
  layout: LayoutSettings;
};

type ColorTheme = {
  primary: string;
  accent: string;
  light: string;
  text: string;
  muted: string;
  sidebar: string;
};

const uid = () => Math.random().toString(36).slice(2, 9);

function fixText(s: string) {
  if (!s) return s;
  return s
    .replace(/【[^】]*】/g, "")
    .replace(/¦canonical_name=[^\s]*/g, "")
    .replace(/entity-/g, "")
    .trim();
}

function fixData(d: ResumeData): ResumeData {
  return {
    ...d,
    name: fixText(d.name),
    title: fixText(d.title),
    summary: fixText(d.summary),
    email: fixText(d.email),
    phone: fixText(d.phone),
    location: fixText(d.location),
    linkedin: fixText(d.linkedin),
    website: fixText(d.website),
    skills: (d.skills || []).map(fixText),
    experience: (d.experience || []).map((e) => ({
      ...e,
      role: fixText(e.role),
      company: fixText(e.company),
      location: fixText(e.location),
      period: fixText(e.period),
      points: (e.points || []).map(fixText),
    })),
    education: (d.education || []).map((ed) => ({
      ...ed,
      school: fixText(ed.school),
      degree: fixText(ed.degree),
      period: fixText(ed.period),
      note: fixText(ed.note),
    })),
    projects: (d.projects || []).map((p) => ({
      ...p,
      name: fixText(p.name),
      link: fixText(p.link || ""),
      detail: fixText(p.detail),
    })),
    certifications: (d.certifications || []).map((c) => ({
      ...c,
      name: fixText(c.name),
      year: fixText(c.year),
    })),
    languages: (d.languages || []).map((l) => ({
      ...l,
      name: fixText(l.name),
      level: fixText(l.level),
    })),
    coverLetter: {
      recipientName: fixText(d.coverLetter?.recipientName || "Hiring Manager"),
      recipientTitle: fixText(d.coverLetter?.recipientTitle || "Talent Acquisition Team"),
      companyName: fixText(d.coverLetter?.companyName || ""),
      body: fixText(d.coverLetter?.body || ""),
    },
  };
}

const STORAGE_KEY = "resumeforge_enterprise_v2";

const COLORS: Record<string, ColorTheme & { label: string }> = {
  c1: { label: "Navy Trust", primary: "#1e3a5f", accent: "#2b6cb0", light: "#ebf4ff", text: "#111827", muted: "#4b5563", sidebar: "#1e3a5f" },
  c2: { label: "Obsidian", primary: "#111827", accent: "#374151", light: "#f3f4f6", text: "#111827", muted: "#4b5563", sidebar: "#111827" },
  c3: { label: "Teal Pro", primary: "#0f766e", accent: "#0d9488", light: "#f0fdfa", text: "#111827", muted: "#374151", sidebar: "#0f766e" },
  c4: { label: "Burgundy", primary: "#7f1d1d", accent: "#991b1b", light: "#fef2f2", text: "#1f2937", muted: "#4b5563", sidebar: "#7f1d1d" },
  c5: { label: "Forest", primary: "#14532d", accent: "#15803d", light: "#f0fdf4", text: "#111827", muted: "#374151", sidebar: "#14532d" },
  c6: { label: "Slate", primary: "#334155", accent: "#475569", light: "#f1f5f9", text: "#0f172a", muted: "#475569", sidebar: "#334155" },
  c7: { label: "Royal Indigo", primary: "#3730a3", accent: "#4f46e5", light: "#eef2ff", text: "#1e1b4b", muted: "#4b5563", sidebar: "#3730a3" },
  c8: { label: "Terracotta", primary: "#9a3412", accent: "#c2410c", light: "#fff7ed", text: "#1f2937", muted: "#4b5563", sidebar: "#9a3412" },
};

const FONTS: Record<string, { label: string; stack: string }> = {
  f1: { label: "Inter / Modern", stack: "Inter, system-ui, -apple-system, sans-serif" },
  f2: { label: "Serif Executive", stack: "Georgia, 'Times New Roman', serif" },
  f3: { label: "Geometric Clean", stack: "'Segoe UI', Roboto, system-ui, sans-serif" },
  f4: { label: "Mono Engineer", stack: "ui-monospace, SFMono-Regular, Menlo, monospace" },
  f5: { label: "Editorial Classic", stack: "'Palatino Linotype', 'Book Antiqua', Palatino, serif" },
};

const TEMPLATES = [
  { id: "executive", name: "Executive Sidebar", desc: "Dark sidebar • Authority" },
  { id: "minimal", name: "Modern Minimal", desc: "Centered • Airy" },
  { id: "bold", name: "Bold Statement", desc: "High contrast • Header block" },
  { id: "classic", name: "Classic Serif", desc: "Editorial • Thin rules" },
  { id: "tech", name: "Tech Grid", desc: "2-col • Skill badges" },
  { id: "creative", name: "Warm Studio", desc: "Cream canvas • Modern" },
  { id: "swiss", name: "Swiss Corporate", desc: "Stark grid • Structured" },
  { id: "compact", name: "FAANG One-Pager", desc: "ATS-Max • Ultra-dense" },
];

const DEFAULT_LAYOUT: LayoutSettings = {
  template: "executive",
  colorName: "c1",
  fontName: "f1",
  fontSize: "md",
  lineHeight: "normal",
  pagePadding: "standard",
  showPhotoInitials: true,
  sectionOrder: ["summary", "experience", "projects", "education", "certifications"],
};

const POWER_VERBS = ["Architected", "Spearheaded", "Scaled", "Optimized", "Reduced", "Increased", "Launched", "Automated", "Mentored", "Delivered"];

const BULLET_FORMULAS = [
  { label: "Impact + Metric", template: "Spearheaded [initiative], increasing [metric] by [X]% across [Y] users." },
  { label: "Cost / Time Savings", template: "Automated [process] using [tool], saving [X] hours/week and $[Y]k annually." },
  { label: "Leadership & Scale", template: "Led cross-functional team of [X] to ship [product] ahead of schedule with 99.9% uptime." },
];

const SAMPLE_RESUME: ResumeData = {
  name: "Alex Mwangi",
  title: "Senior Software Engineer",
  summary:
    "Senior Software Engineer with 6+ years building high-throughput distributed systems and web applications used by 2M+ users. Cut P95 API latency by 42% and saved $180k/year in cloud spend.",
  email: "alex.mwangi@email.com",
  phone: "+254 712 345 678",
  location: "Nairobi, Kenya",
  linkedin: "linkedin.com/in/alexmwangi",
  website: "alexmwangi.dev",
  skills: ["TypeScript", "React", "Next.js", "Node.js", "PostgreSQL", "AWS", "Docker", "Kubernetes", "GraphQL", "Redis"],
  experience: [
    {
      id: "exp1",
      role: "Senior Software Engineer",
      company: "Safaricom Digital",
      location: "Nairobi",
      period: "2023 - Present",
      points: [
        "Architected and led a team of 5 engineers rebuilding the merchant dashboard serving 2M+ active users",
        "Reduced P95 API latency by 42% via event-driven Node.js services and Redis caching",
        "Cut annual AWS infrastructure spend by $180k through right-sizing and autoscaling",
      ],
    },
    {
      id: "exp2",
      role: "Software Engineer",
      company: "Cellulant",
      location: "Nairobi",
      period: "2021 - 2023",
      points: [
        "Engineered cross-border checkout flow processing $12M/month with 99.95% uptime",
        "Shipped mobile merchant experience reaching 500k+ downloads with a 4.8 rating",
      ],
    },
  ],
  education: [{ id: "edu1", school: "University of Nairobi", degree: "BSc Computer Science", period: "2015 - 2019", note: "First Class Honours" }],
  projects: [{ id: "prj1", name: "Real-Time Ledger Engine", link: "github.com/alexmwangi/ledger", detail: "High-throughput transaction stream processor with sub-second analytics" }],
  certifications: [{ id: "crt1", name: "AWS Certified Solutions Architect – Associate", year: "2023" }],
  languages: [
    { id: "lng1", name: "English", level: "Fluent" },
    { id: "lng2", name: "Swahili", level: "Native" },
  ],
  coverLetter: {
    recipientName: "Hiring Manager",
    recipientTitle: "VP of Engineering",
    companyName: "Stripe",
    body: "I am excited to apply for the Senior Software Engineer role. Over the past six years, I have built high-availability payment systems serving over 2 million users.\n\nMost recently, I led a five-engineer squad that reduced P95 API latency by 42% and saved $180,000 annually in cloud infrastructure costs.\n\nI would welcome the chance to discuss how I can contribute to your engineering team.",
  },
};

const SCALE_MAP = {
  fontSize: {
    sm: { body: "11px", h1: "26px", h2: "12px" },
    md: { body: "12px", h1: "30px", h2: "13px" },
    lg: { body: "13px", h1: "34px", h2: "14px" },
  },
  lineHeight: {
    tight: "1.35",
    normal: "1.52",
    relaxed: "1.7",
  },
  padding: {
    compact: "22px",
    standard: "30px",
    airy: "40px",
  },
};

function calcATS(d: ResumeData) {
  let score = 0;
  const tips: string[] = [];
  if (d.name.trim()) score += 10;
  else tips.push("Add your full name");
  if (d.title.trim()) score += 10;
  else tips.push("Add a target job title");
  if (d.email.includes("@")) score += 10;
  else tips.push("Add a valid email");
  if (d.summary.length >= 120) score += 15;
  else tips.push("Expand summary to 120+ characters");
  const bullets = d.experience.flatMap((e) => e.points.filter(Boolean));
  if (bullets.length >= 5) score += 20;
  else tips.push("Add at least 5 achievement bullets");
  if (bullets.some((b) => /\d+%|\$\d+|\d+\+/.test(b))) score += 15;
  else tips.push("Include measurable numbers (%, $, or scale) in bullets");
  if (bullets.some((b) => POWER_VERBS.some((v) => b.toLowerCase().startsWith(v.toLowerCase())))) score += 10;
  else tips.push("Start bullets with strong action verbs");
  if (d.skills.length >= 6) score += 10;
  else tips.push("Add at least 6 core skills");
  return { score: Math.min(100, score), tips };
}

function SectionHeading({ children, color, font, borderBottom }: { children: React.ReactNode; color: string; font: string; borderBottom?: boolean }) {
  return (
    <h3
      style={{ color, fontFamily: font, borderColor: borderBottom ? color : undefined }}
      className={`text-[10.5px] font-bold uppercase tracking-[0.18em] mb-2 ${borderBottom ? "border-b pb-1" : ""}`}
    >
      {children}
    </h3>
  );
}

function ExperienceBlock({ data, font, bodySize, lineHeight }: { data: ResumeData; font: string; bodySize: string; lineHeight: string }) {
  return (
    <div className="space-y-3">
      {data.experience.map((exp) => (
        <div key={exp.id}>
          <div className="flex justify-between items-baseline gap-2">
            <p style={{ fontFamily: font }} className="font-bold text-[13px] text-slate-900">
              {exp.role}
            </p>
            <span className="text-[10.5px] text-slate-500 shrink-0">{exp.period}</span>
          </div>
          <p className="text-[11px] text-slate-600 font-medium">
            {exp.company}
            {exp.location ? ` • ${exp.location}` : ""}
          </p>
          <ul style={{ fontSize: bodySize, lineHeight }} className="list-disc ml-4 mt-1 text-slate-800 space-y-0.5">
            {exp.points.filter(Boolean).map((pt, i) => (
              <li key={i}>{pt}</li>
            ))}
          </ul>
        </div>
      ))}
    </div>
  );
}

function PreviewCanvas({ layout, data, color, font, mode }: { layout: LayoutSettings; data: ResumeData; color: ColorTheme; font: string; mode: "resume" | "cover" }) {
  const d = fixData(data);
  const scale = SCALE_MAP.fontSize[layout.fontSize];
  const lh = SCALE_MAP.lineHeight[layout.lineHeight];
  const pad = SCALE_MAP.padding[layout.pagePadding];
  const initials =
    d.name
      .split(" ")
      .filter(Boolean)
      .map((n) => n[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || "CV";
  const contactLine = [d.email, d.phone, d.location, d.linkedin, d.website].filter(Boolean).join(" • ");

  if (mode === "cover") {
    return (
      <div style={{ fontFamily: font, padding: pad, fontSize: scale.body, lineHeight: lh }} className="bg-white min-h-[297mm] text-slate-900 text-left">
        <div className="border-b-2 pb-4 mb-6 flex justify-between items-end" style={{ borderColor: color.primary }}>
          <div>
            <h1 className="text-[26px] font-bold">{d.name}</h1>
            <p style={{ color: color.primary }} className="text-xs font-bold uppercase tracking-wider mt-1">
              {d.title}
            </p>
          </div>
          <p className="text-[11px] text-slate-600 text-right">{contactLine}</p>
        </div>
        <div className="mb-5 text-xs text-slate-700">
          <p className="font-bold text-slate-900">{d.coverLetter.recipientName}</p>
          <p>{d.coverLetter.recipientTitle}</p>
          {d.coverLetter.companyName && <p className="font-semibold">{d.coverLetter.companyName}</p>}
        </div>
        <div className="space-y-4 text-slate-800">
          <p className="font-semibold">Dear {d.coverLetter.recipientName || "Hiring Manager"},</p>
          {d.coverLetter.body.split("\n\n").map((p, i) => (
            <p key={i} className="whitespace-pre-line">
              {p}
            </p>
          ))}
          <div className="pt-4">
            <p>Sincerely,</p>
            <p style={{ color: color.primary }} className="font-bold text-sm mt-2">
              {d.name}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const sections = layout.sectionOrder.map((key) => {
    if (key === "summary" && d.summary) {
      return (
        <div key={key} className="mt-4">
          <SectionHeading color={color.primary} font={font} borderBottom>
            Summary
          </SectionHeading>
          <p className="text-slate-700">{d.summary}</p>
        </div>
      );
    }
    if (key === "experience" && d.experience.length > 0) {
      return (
        <div key={key} className="mt-4">
          <SectionHeading color={color.primary} font={font} borderBottom>
            Experience
          </SectionHeading>
          <ExperienceBlock data={d} font={font} bodySize={scale.body} lineHeight={lh} />
        </div>
      );
    }
    if (key === "projects" && d.projects.length > 0) {
      return (
        <div key={key} className="mt-4">
          <SectionHeading color={color.primary} font={font} borderBottom>
            Projects
          </SectionHeading>
          {d.projects.map((p) => (
            <p key={p.id} className="mb-1 text-slate-800">
              <b>{p.name}</b> — {p.detail}
            </p>
          ))}
        </div>
      );
    }
    if (key === "education" && d.education.length > 0) {
      return (
        <div key={key} className="mt-4">
          <SectionHeading color={color.primary} font={font} borderBottom>
            Education
          </SectionHeading>
          {d.education.map((ed) => (
            <p key={ed.id} className="mb-1 text-slate-800">
              <b>{ed.degree}</b> — {ed.school} ({ed.period})
            </p>
          ))}
        </div>
      );
    }
    if (key === "certifications" && d.certifications.length > 0) {
      return (
        <div key={key} className="mt-4">
          <SectionHeading color={color.primary} font={font} borderBottom>
            Certifications
          </SectionHeading>
          {d.certifications.map((c) => (
            <p key={c.id} className="mb-1 text-slate-800">
              {c.name} ({c.year})
            </p>
          ))}
        </div>
      );
    }
    return null;
  });

  if (layout.template === "executive") {
    return (
      <div style={{ fontFamily: font, fontSize: scale.body, lineHeight: lh }} className="flex bg-white min-h-[297mm] text-slate-900 text-left">
        <div style={{ backgroundColor: color.sidebar, padding: pad }} className="w-[32%] text-white shrink-0">
          {layout.showPhotoInitials && (
            <div className="w-12 h-12 rounded-full bg-white text-slate-900 flex items-center justify-center font-bold mb-4">
              {initials}
            </div>
          )}
          <p className="text-[10.5px] font-bold uppercase tracking-widest opacity-80 mb-2">Contact</p>
          <p className="text-[11px] whitespace-pre-line opacity-95 mb-5">{[d.email, d.phone, d.location, d.linkedin].filter(Boolean).join("\n")}</p>
          <p className="text-[10.5px] font-bold uppercase tracking-widest opacity-80 mb-2">Skills</p>
          <div className="flex flex-wrap gap-1.5">
            {d.skills.map((s) => (
              <span key={s} className="bg-white text-slate-900 text-[10.5px] px-2 py-0.5 rounded font-medium">
                {s}
              </span>
            ))}
          </div>
        </div>
        <div style={{ padding: pad }} className="flex-1">
          <h1 style={{ fontSize: scale.h1 }} className="font-bold tracking-tight">
            {d.name}
          </h1>
          <p style={{ color: color.primary, fontSize: scale.h2 }} className="font-bold mt-0.5">
            {d.title}
          </p>
          {sections}
        </div>
      </div>
    );
  }

  return (
    <div style={{ fontFamily: font, fontSize: scale.body, lineHeight: lh, padding: pad }} className="bg-white min-h-[297mm] text-slate-900 text-left">
      <div className="border-b-2 pb-4" style={{ borderColor: color.primary }}>
        <h1 style={{ fontSize: scale.h1 }} className="font-bold tracking-tight">
          {d.name}
        </h1>
        <p style={{ color: color.primary, fontSize: scale.h2 }} className="font-bold mt-0.5">
          {d.title}
        </p>
        <p className="text-[10.5px] text-slate-600 mt-1">{contactLine}</p>
      </div>
      {d.skills.length > 0 && (
        <p className="text-[11px] text-slate-700 mt-3">
          <b>Skills:</b> {d.skills.join(" • ")}
        </p>
      )}
      {sections}
    </div>
  );
}

export default function TemplatesPage() {
  const [data, setData] = useState<ResumeData>(SAMPLE_RESUME);
  const [layout, setLayout] = useState<LayoutSettings>(DEFAULT_LAYOUT);
  const [mode, setMode] = useState<"resume" | "cover">("resume");
  const [profiles, setProfiles] = useState<SavedProfile[]>([]);
  const [profileName, setProfileName] = useState("Main Profile");
  const [skillText, setSkillText] = useState("");
  const printRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) setProfiles(JSON.parse(saved));
    } catch {
      // ignore storage errors
    }
  }, []);

  const color = COLORS[layout.colorName] || COLORS.c1;
  const font = FONTS[layout.fontName]?.stack || FONTS.f1.stack;
  const ats = useMemo(() => calcATS(data), [data]);

  const handleSave = () => {
    const next: SavedProfile[] = [
      { id: uid(), profileName: profileName.trim() || "Untitled", updatedAt: new Date().toLocaleTimeString(), data: fixData(data), layout },
      ...profiles.slice(0, 9),
    ];
    setProfiles(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const handleAddSkill = () => {
    const added = skillText
      .split(",")
      .map((s) => fixText(s))
      .filter(Boolean);
    if (!added.length) return;
    setData({ ...data, skills: Array.from(new Set([...data.skills, ...added])) });
    setSkillText("");
  };

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <header className="bg-slate-900 text-white px-5 py-3 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3">
          <span className="font-bold text-base">ResumeForge</span>
          <span className="text-xs bg-emerald-500/20 text-emerald-300 px-2.5 py-0.5 rounded-full font-semibold">ATS Score: {ats.score}/100</span>
        </div>
        <div className="flex items-center gap-2">
          <input
            value={profileName}
            onChange={(e) => setProfileName(e.target.value)}
            className="bg-slate-800 text-xs px-2.5 py-1.5 rounded border border-slate-700"
            placeholder="Profile name"
          />
          <button onClick={handleSave} className="bg-slate-700 hover:bg-slate-600 text-xs font-semibold px-3 py-1.5 rounded">
            Save
          </button>
          <button onClick={() => window.print()} className="bg-blue-600 hover:bg-blue-500 text-xs font-semibold px-3 py-1.5 rounded">
            Print / PDF
          </button>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 p-4 lg:p-6 max-w-[1600px] mx-auto">
        <aside className="lg:col-span-5 bg-white rounded-xl border border-slate-200 p-4 space-y-4 print:hidden">
          <div className="grid grid-cols-2 gap-2">
            <input value={data.name} onChange={(e) => setData({ ...data, name: e.target.value })} className="border rounded px-2.5 py-1.5 text-sm" placeholder="Name" />
            <input value={data.title} onChange={(e) => setData({ ...data, title: e.target.value })} className="border rounded px-2.5 py-1.5 text-sm" placeholder="Title" />
          </div>

          <textarea
            rows={3}
            value={data.summary}
            onChange={(e) => setData({ ...data, summary: e.target.value })}
            className="w-full border rounded px-2.5 py-1.5 text-sm"
            placeholder="Summary"
          />

          <div className="flex gap-2">
            <input
              value={skillText}
              onChange={(e) => setSkillText(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), handleAddSkill())}
              className="flex-1 border rounded px-2.5 py-1.5 text-sm"
              placeholder="Add skills (comma-separated)"
            />
            <button onClick={handleAddSkill} className="bg-slate-900 text-white text-xs font-semibold px-3 rounded">
              Add
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <select value={layout.template} onChange={(e) => setLayout({ ...layout, template: e.target.value })} className="border rounded px-2 py-1.5 text-xs">
              {TEMPLATES.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <select value={layout.colorName} onChange={(e) => setLayout({ ...layout, colorName: e.target.value })} className="border rounded px-2 py-1.5 text-xs">
              {Object.entries(COLORS).map(([k, c]) => (
                <option key={k} value={k}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {BULLET_FORMULAS.map((f) => (
              <button
                key={f.label}
                onClick={() => {
                  const nextExp = [...data.experience];
                  if (nextExp[0]) nextExp[0] = { ...nextExp[0], points: [...nextExp[0].points, f.template] };
                  setData({ ...data, experience: nextExp });
                }}
                className="text-[11px] bg-slate-100 hover:bg-slate-200 px-2 py-1 rounded font-medium"
              >
                + {f.label}
              </button>
            ))}
          </div>

          {ats.tips.length > 0 && (
            <div className="bg-amber-50 border border-amber-200 rounded p-3 text-xs space-y-1">
              <p className="font-bold text-amber-900">ATS Suggestions</p>
              <ul className="list-disc ml-4 text-amber-800">
                {ats.tips.map((tip) => (
                  <li key={tip}>{tip}</li>
                ))}
              </ul>
            </div>
          )}
        </aside>

        <main className="lg:col-span-7 space-y-3">
          <div className="flex gap-2 bg-white p-2 rounded-xl border border-slate-200 print:hidden">
            <button onClick={() => setMode("resume")} className={`text-xs font-semibold px-3 py-1 rounded ${mode === "resume" ? "bg-slate-900 text-white" : "text-slate-600"}`}>
              Resume
            </button>
            <button onClick={() => setMode("cover")} className={`text-xs font-semibold px-3 py-1 rounded ${mode === "cover" ? "bg-slate-900 text-white" : "text-slate-600"}`}>
              Cover Letter
            </button>
          </div>
          <div ref={printRef} className="shadow-lg border border-slate-200 bg-white overflow-hidden">
            <PreviewCanvas layout={layout} data={data} color={color} font={font} mode={mode} />
          </div>
        </main>
      </div>
    </div>
  );
}