export interface FinalResumePayload {
  contactInfo: { name: string; email: string; phone: string; location: string; links: string[] };
  summary: string;
  experience: { role: string; company: string; duration: string; bullets: string[] }[];
  projects: { name: string; techStack: string[]; bullets: string[] }[];
  skills: { category: string; items: string[] }[];
  education?: string[];
  certifications?: string[];
  activities?: string[];
  achievements?: string[];
  additionalInformation?: string[];
}

export type ResumeExportFormat = "pdf" | "docx";
