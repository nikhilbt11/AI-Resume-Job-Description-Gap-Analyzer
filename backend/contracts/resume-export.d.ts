export type ResumeSection = "summary" | "skills" | "experience" | "projects" | "certifications" | "education" | "extras";
export type ResumeFontFamily = "Inter" | "Calibri" | "Georgia";
export type ResumeFontSize = "compact" | "standard" | "comfortable";
export type ResumeAccent = "#0f172a" | "#1e3a8a" | "#065f46";
export interface ResumeStyleConfig {
  fontFamily?: ResumeFontFamily;
  fontSize?: ResumeFontSize;
  accentColor?: ResumeAccent;
  sectionOrder?: ResumeSection[];
  hiddenSections?: ResumeSection[];
}

export interface FinalResumePayload {
  contactInfo: { name: string; email: string; phone: string; location: string; links: string[] };
  summary: string;
  experience: { role: string; company: string; duration: string; bullets: string[] }[];
  projects: { name: string; duration?: string; techStack: string[]; links?: string[]; bullets: string[] }[];
  skills: { category: string; items: string[] }[];
  education?: string[];
  certifications?: string[];
  activities?: string[];
  achievements?: string[];
  additionalInformation?: string[];
  styleConfig?: ResumeStyleConfig;
}

export type ResumeExportFormat = "pdf" | "docx";
