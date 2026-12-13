"use client";

import { useState, type ChangeEvent, type CSSProperties, type FormEvent, type KeyboardEvent } from "react";
import type { FinalResumePayload } from "../../shared/resume-export.js";
import { a4, cleanBullet, cleanExtra, densities, extras, fonts, profileKind, resumeStyle, sectionLabels, visibleSections } from "../../backend/src/services/resume-layout";

export type HighlightedResumeBullet = {
  section: "experience" | "projects";
  entryIndex: number;
  bulletIndex: number;
};

export function replaceAt<T>(items: T[], index: number, value: T) {
  return items.map((item, position) => position === index ? value : item);
}

function removeAt<T>(items: T[], index: number) {
  return items.filter((_, position) => position !== index);
}

export function moveItem<T>(items: T[], from: number, to: number) {
  if (to < 0 || to >= items.length || from === to) return items;
  const result = [...items];
  const [item] = result.splice(from, 1);
  result.splice(to, 0, item);
  return result;
}

function Inline({ label, value, onChange, multiline = false, shown, limit = 500 }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  multiline?: boolean;
  shown?: string;
  limit?: number;
}) {
  const [input, setInput] = useState<{ before: string; value: string } | null>(null);
  if (!input) {
    return <button className="paper-inline" type="button" aria-label={"Edit " + label} data-empty={!value.trim()}
      onClick={() => setInput({ before: value, value })}>{value.trim() ? (shown ?? value) : label}</button>;
  }

  const props = {
    autoFocus: true,
    "aria-label": label,
    maxLength: limit,
    value: input.value,
    className: "paper-input",
    onBlur: () => setInput(null),
    onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      const value = event.target.value;
      setInput({ ...input, value });
      onChange(value);
    },
    onKeyDown: (event: KeyboardEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        onChange(input.before);
        setInput(null);
      } else if (event.key === "Enter" && (!multiline || event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        setInput(null);
      }
    },
  };
  return multiline ? <textarea rows={1} {...props} /> : <input type="text" {...props} />;
}

function ListActions({ label, index, length, onMove, onDelete }: {
  label: string; index: number; length: number; onMove: (to: number) => void; onDelete: () => void;
}) {
  return <span className="paper-actions" role="group" aria-label={label + " actions"}>
    <button type="button" aria-label={"Move " + label + " up"} disabled={!index} onClick={() => onMove(index - 1)}>↑</button>
    <button type="button" aria-label={"Move " + label + " down"} disabled={index === length - 1} onClick={() => onMove(index + 1)}>↓</button>
    <button type="button" aria-label={"Delete " + label} onClick={onDelete}>×</button>
  </span>;
}

function TextEntries({ items, itemLabel, action, bullets = false, highlightedIndex, onChange }: {
  items: string[]; itemLabel: string; action: string; bullets?: boolean; onChange: (items: string[]) => void;
  highlightedIndex?: number;
}) {
  return <>
    <ul className={bullets ? "paper-bullets" : "paper-entries"}>
      {items.map((value, index) => {
        const label = itemLabel + " " + (index + 1);
        return <li key={index} data-weave-highlighted={highlightedIndex === index || undefined}>
          <Inline label={label} value={bullets ? cleanBullet(value) : value} multiline
            limit={10_000} onChange={(text) => onChange(replaceAt(items, index, text))} />
          <ListActions label={label} index={index} length={items.length}
            onMove={(to) => onChange(moveItem(items, index, to))} onDelete={() => onChange(removeAt(items, index))} />
        </li>;
      })}
    </ul>
    <button type="button" className="paper-add" disabled={items.length >= 120}
      aria-label={action.replace("+ ", "") + " to " + itemLabel.replace(/ (?:bullet|entry)$/, "")}
      onClick={() => onChange([...items, ""])}>{action}</button>
  </>;
}

function AddSkill({ label, onAdd }: { label: string; onAdd: (value: string) => void }) {
  const [adding, setAdding] = useState(false);
  const [value, setValue] = useState("");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!value.trim()) return;
    onAdd(value.trim());
    setValue("");
  }
  return adding ? (
    <form className="paper-skill-input" onSubmit={submit}>
      <input autoFocus className="paper-input" value={value} maxLength={500} aria-label={label}
        onChange={(event) => setValue(event.target.value)} />
      <button type="submit" className="paper-add" disabled={!value.trim()}>Add</button>
      <button type="button" className="paper-add" onClick={() => { setValue(""); setAdding(false); }}>Done</button>
    </form>
  ) : <button type="button" className="paper-add" onClick={() => setAdding(true)}>+ Add Skill</button>;
}

const profileNames = ["LinkedIn", "GitHub"] as const;
const basicContacts = [["phone", "Phone"], ["email", "Email"], ["location", "Location"]] as const;

function PaperHeader({ contact, onChange }: {
  contact: FinalResumePayload["contactInfo"];
  onChange: (contact: FinalResumePayload["contactInfo"]) => void;
}) {
  const links = profileNames.map((name) => ({ name, index: contact.links.findIndex((link) => profileKind(link) === name) }));
  return <header className="paper-header">
    <h3 className="resume-name"><Inline label="Full name" value={contact.name} onChange={(name) => onChange({ ...contact, name })} /></h3>
    <div className="resume-contact">
      {basicContacts.map(([key, label]) =>
        <Inline key={key} label={label} value={contact[key]} onChange={(value) => onChange({ ...contact, [key]: value })} />)}
      {links.map(({ name, index }) => {
        const value = contact.links[index] ?? "";
        return <ProfileLink key={name} name={name} value={value} onCommit={(next) => {
          if (index === -1 && contact.links.length >= 24) return;
          const links = !next ? removeAt(contact.links, index) : index === -1 ? [...contact.links, next] : replaceAt(contact.links, index, next);
          onChange({ ...contact, links });
        }} />;
      })}
      {contact.links.map((value, index) => links.some((link) => link.index === index) ? null : (
        <Inline key={index} label={"Website " + (index + 1)} value={value} limit={2048}
          onChange={(text) => onChange({ ...contact, links: replaceAt(contact.links, index, text) })} />
      ))}
      <button type="button" className="paper-add" disabled={contact.links.length >= 24}
        onClick={() => onChange({ ...contact, links: [...contact.links, ""] })}>+ Add Link</button>
    </div>
  </header>;
}

function ProfileLink({ name, value, onCommit }: {
  name: typeof profileNames[number]; value: string; onCommit: (value: string) => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);
  function finish(valueFromInput: string) {
    const text = valueFromInput.trim();
    if (text && text !== value) {
      const url = URL.parse(/^[a-z][a-z\d+.-]*:/i.test(text) ? text : "https://" + text);
      const domain = name === "LinkedIn" ? "linkedin.com" : "github.com";
      if (!url || !/^https?:$/.test(url.protocol) || url.username || url.password ||
          (url.hostname !== domain && !url.hostname.endsWith("." + domain))) {
        setInvalid(true);
        return;
      }
      onCommit(url.href);
    } else if (text !== value) {
      onCommit("");
    }
    setInvalid(false);
    setEditing(null);
  }
  return editing === null
    ? <button type="button" className="paper-inline" data-empty={!value} aria-label={"Edit " + name + " link"}
        onClick={() => setEditing(value)}>{name}</button>
    : <input autoFocus className="paper-input" type="text" maxLength={2048} aria-label={name + " link"}
        aria-invalid={invalid} title={invalid ? "Enter a valid " + name + " profile URL" : undefined}
        value={editing} onChange={(event) => { setInvalid(false); setEditing(event.target.value); }}
        onBlur={(event) => finish(event.currentTarget.value)} onKeyDown={(event) => {
          if (event.key === "Enter") { event.preventDefault(); finish(event.currentTarget.value); }
          if (event.key === "Escape") { event.stopPropagation(); setInvalid(false); setEditing(null); }
        }} />;
}

function PaperSkills({ skills, onChange, onMoveSkill }: {
  skills: FinalResumePayload["skills"];
  onChange: (items: FinalResumePayload["skills"]) => void;
  onMoveSkill: (keyword: string, targetIndex: number) => void;
}) {
  const groups = skills.length ? skills : [{ category: "", items: [] }];
  return <>
    {groups.map((group, index) => {
      const update = (value: typeof group) => onChange(replaceAt(groups, index, value));
      return <div className="paper-skill-group" key={index}>
        <div className="paper-entry-heading">
          <Inline label={"Skill category " + (index + 1)} value={group.category} onChange={(category) => update({ ...group, category })} />
          {groups.length > 1 && <button className="paper-add" type="button" onClick={() => onChange(removeAt(groups, index))}>Remove category</button>}
        </div>
        <ul className="paper-skill-list">
          {group.items.map((item, skill) => <li key={skill}>
            <Inline label={"Skill " + (skill + 1) + " in category " + (index + 1)} value={item}
              onChange={(value) => update({ ...group, items: replaceAt(group.items, skill, value) })} />
            {groups.length > 1 && <select className="paper-skill-move" aria-label={"Move " + item + " to category"}
              value={index} onChange={(event) => onMoveSkill(item, Number(event.target.value))}>
              {groups.map((target, targetIndex) => <option key={targetIndex} value={targetIndex}>
                {target.category.trim() || "Uncategorized skills"}
              </option>)}
            </select>}
            <button type="button" aria-label={"Remove " + (item || "skill " + (skill + 1))}
              onClick={() => update({ ...group, items: removeAt(group.items, skill) })}>×</button>
          </li>)}
        </ul>
        {group.items.length < 200 && <AddSkill label={"New skill in category " + (index + 1)}
          onAdd={(item) => { if (!group.items.some((value) => value.toLowerCase() === item.toLowerCase())) update({ ...group, items: [...group.items, item] }); }} />}
      </div>;
    })}
    <button type="button" className="paper-add" disabled={groups.length >= 120}
      onClick={() => onChange([...groups, { category: "", items: [] }])}>+ Add Category</button>
  </>;
}

function PaperExperience({ items, highlightedBullet, onChange }: {
  items: FinalResumePayload["experience"]; onChange: (items: FinalResumePayload["experience"]) => void;
  highlightedBullet?: HighlightedResumeBullet;
}) {
  return <>
    {items.map((job, index) => {
      const label = "Experience " + (index + 1);
      const update = (patch: Partial<typeof job>) => onChange(replaceAt(items, index, { ...job, ...patch }));
      return <div className="paper-entry" key={index}>
        <div className="paper-entry-heading">
          <h5><Inline label={label + " role"} value={job.role} onChange={(role) => update({ role })} />
            {" | "}<Inline label={label + " company"} value={job.company} onChange={(company) => update({ company })} /></h5>
          <button className="paper-add" type="button" aria-label={"Delete " + label} onClick={() => onChange(removeAt(items, index))}>Remove</button>
        </div>
        <p className="resume-detail"><Inline label={label + " duration"} value={job.duration} onChange={(duration) => update({ duration })} /></p>
        <TextEntries items={job.bullets} itemLabel={label + " bullet"} action="+ Add Bullet" bullets
          highlightedIndex={highlightedBullet?.section === "experience" && highlightedBullet.entryIndex === index
            ? highlightedBullet.bulletIndex : undefined}
          onChange={(bullets) => update({ bullets })} />
      </div>;
    })}
    <button type="button" className="paper-add" disabled={items.length >= 120}
      onClick={() => onChange([...items, { role: "", company: "", duration: "", bullets: [""] }])}>+ Add Experience</button>
  </>;
}

function PaperProjects({ items, highlightedBullet, onChange }: {
  items: FinalResumePayload["projects"]; onChange: (items: FinalResumePayload["projects"]) => void;
  highlightedBullet?: HighlightedResumeBullet;
}) {
  return <>
    {items.map((project, index) => {
      const label = "Project " + (index + 1);
      const update = (patch: Partial<typeof project>) => onChange(replaceAt(items, index, { ...project, ...patch }));
      return <div className="paper-entry" key={index}>
        <div className="paper-entry-heading">
          <h5><Inline label={label + " title"} value={project.name} onChange={(name) => update({ name })} /></h5>
          <button className="paper-add" type="button" aria-label={"Delete " + label} onClick={() => onChange(removeAt(items, index))}>Remove</button>
        </div>
        <p className="resume-detail"><Inline label={label + " duration"} value={project.duration ?? ""}
          onChange={(duration) => update({ duration })} /></p>
        <p className="resume-detail"><strong>Tech Stack: </strong><Inline label={label + " tech stack"}
          value={project.techStack.join(", ")} limit={4000}
          onChange={(text) => update({ techStack: text.split(",").map((item) => item.trim().slice(0, 500)).filter(Boolean).slice(0, 120) })} /></p>
        <p className="resume-detail"><strong>Links: </strong><Inline label={label + " links"}
          value={project.links?.join(" | ") ?? ""} limit={10_000}
          onChange={(text) => update({ links: text.split("|").map((link) => link.trim()).filter(Boolean) })} /></p>
        <TextEntries items={project.bullets} itemLabel={label + " bullet"} action="+ Add Bullet" bullets
          highlightedIndex={highlightedBullet?.section === "projects" && highlightedBullet.entryIndex === index
            ? highlightedBullet.bulletIndex : undefined}
          onChange={(bullets) => update({ bullets })} />
      </div>;
    })}
    <button type="button" className="paper-add" disabled={items.length >= 120}
      onClick={() => onChange([...items, { name: "", techStack: [], bullets: [""] }])}>+ Add Project</button>
  </>;
}

export function ResumePaperEditor({ resume, onChange, onMoveSkill, highlightedBullet }: {
  resume: FinalResumePayload;
  onChange: (next: FinalResumePayload) => void;
  onMoveSkill: (keyword: string, targetIndex: number) => void;
  highlightedBullet?: HighlightedResumeBullet;
}) {
  const style = resumeStyle(resume.styleConfig);
  const density = densities[style.fontSize];
  const custom = {
    "--paper-accent": style.accentColor,
    "--paper-font": fonts[style.fontFamily],
    "--paper-text": density.body,
    "--paper-leading": density.leading,
    "--paper-spacing": density.space,
    "--paper-width": a4.width,
    "--paper-ratio": a4.height / a4.width,
    "--paper-margin": a4.margin,
  } as CSSProperties;
  return (
    <div className="studio-viewport">
      <article className="resume-paper studio-paper" aria-label="Live editable A4 resume" style={custom}>
        <PaperHeader contact={resume.contactInfo} onChange={(contactInfo) => onChange({ ...resume, contactInfo })} />
        {visibleSections(style).map((id) => <section key={id} aria-label={sectionLabels[id]}>
          {id !== "extras" && <h4>{sectionLabels[id].toUpperCase()}</h4>}
          {id === "summary" && <p><Inline label="Summary" value={resume.summary} multiline limit={40_000}
            onChange={(summary) => onChange({ ...resume, summary })} /></p>}
          {id === "skills" && <PaperSkills skills={resume.skills} onChange={(skills) => onChange({ ...resume, skills })}
            onMoveSkill={onMoveSkill} />}
          {id === "experience" && <PaperExperience items={resume.experience} highlightedBullet={highlightedBullet}
            onChange={(experience) => onChange({ ...resume, experience })} />}
          {id === "projects" && <PaperProjects items={resume.projects} highlightedBullet={highlightedBullet}
            onChange={(projects) => onChange({ ...resume, projects })} />}
          {(id === "education" || id === "certifications") && <TextEntries itemLabel={sectionLabels[id] + " entry"} action="+ Add Entry"
            items={resume[id] ?? []} onChange={(entries) => onChange({ ...resume, [id]: entries })} />}
          {id === "extras" && extras.map(([key, label]) => <div key={key}>
            <h4>{label.toUpperCase()}</h4>
            <TextEntries items={resume[key] ?? []} itemLabel={label + " entry"} action="+ Add Entry"
              onChange={(entries) => onChange({ ...resume, [key]: entries.map((value) => cleanExtra(key, value)) })} />
          </div>)}
        </section>)}
      </article>
    </div>
  );
}
