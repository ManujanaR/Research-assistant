"use client";

import React, { useState } from "react";
import { ApiError, PreferredLanguage, ProfileUpdate, ResearchRole } from "@/lib/api";

export interface ProfileFormProps {
  initialDisplayName?: string | null;
  initialProfile?: Partial<ProfileUpdate>;
  onSave: (name: string | null, profile?: ProfileUpdate) => Promise<void> | void;
  onCancel?: () => void;
}

export function ProfileForm({
  initialDisplayName,
  initialProfile,
  onSave,
  onCancel,
}: ProfileFormProps) {
  const [name, setName] = useState<string>(initialDisplayName ?? "");
  const [role, setRole] = useState<ResearchRole | "">(initialProfile?.role ?? "");
  const [institution, setInstitution] = useState(initialProfile?.institution ?? "");
  const [interests, setInterests] = useState((initialProfile?.research_interests ?? []).join(", "));
  const [language, setLanguage] = useState<PreferredLanguage | "">(initialProfile?.preferred_language ?? "");
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState<boolean>(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmed = name.trim();

    if (trimmed.length > 60) {
      setError("Display name must be 60 characters or fewer.");
      return;
    }

    for (const ch of trimmed) {
      if (
        !(
          /[a-zA-Z0-9]/.test(ch) ||
          ch === " " ||
          ch === "." ||
          ch === "'" ||
          ch === "-"
        )
      ) {
        setError("Display name contains characters that are not allowed.");
        return;
      }
    }
    const researchInterests = interests.split(",").map((item) => item.trim()).filter(Boolean);
    if (researchInterests.length > 5 || researchInterests.some((item) => item.length > 40)) {
      setError("Add up to five research interests, each 40 characters or fewer.");
      return;
    }

    setIsSaving(true);
    try {
      const displayName = trimmed.length > 0 ? trimmed : null;
      await onSave(displayName, {
        display_name: displayName,
        role: role || null,
        institution: institution.trim() || null,
        research_interests: researchInterests,
        preferred_language: language || null,
      });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.detail);
      } else if (err instanceof Error) {
        setError(err.message);
      } else {
        setError("Failed to update profile.");
      }
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form
      data-testid="profile-form"
      onSubmit={handleSubmit}
      className="flex flex-col gap-4 text-left"
    >
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <label
            htmlFor="display-name-input"
            className="text-xs sm:text-sm font-medium text-text-primary"
          >
            Display name
          </label>
          <span
            data-testid="profile-char-counter"
            className="text-xs text-text-secondary"
          >
            {name.length}/60
          </span>
        </div>
        <input
          id="display-name-input"
          data-testid="profile-name-input"
          type="text"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (error) setError(null);
          }}
          placeholder="e.g. Ada Lovelace"
          aria-describedby={error ? "display-name-error" : undefined}
          className="w-full px-3 py-2 text-sm rounded-xl border border-border-subtle bg-bg-base text-text-primary placeholder:text-text-secondary/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 transition-colors"
        />
        {error && (
          <div
            id="display-name-error"
            data-testid="profile-form-error"
            role="alert"
            className="text-xs text-red-600 dark:text-red-400 mt-1"
          >
            {error}
          </div>
        )}
      </div>

      <div className="border-t border-border-subtle pt-4"><h3 className="mb-3 text-sm font-semibold">Research profile</h3><div className="flex flex-col gap-3">
        <div className="flex flex-col gap-1.5"><label htmlFor="profile-role" className="text-xs sm:text-sm font-medium">Role</label><select id="profile-role" value={role} onChange={(e) => setRole(e.target.value as ResearchRole | "")} className="rounded-xl border border-border-subtle bg-bg-base px-3 py-2 text-sm"><option value="">Not set</option><option value="student">Student</option><option value="researcher">Researcher</option><option value="lecturer">Lecturer</option><option value="professor">Professor</option><option value="industry">Industry professional</option><option value="other">Other</option></select></div>
        <div className="flex flex-col gap-1.5"><label htmlFor="profile-institution" className="text-xs sm:text-sm font-medium">Institution or organization</label><input id="profile-institution" value={institution} onChange={(e) => setInstitution(e.target.value)} maxLength={120} className="rounded-xl border border-border-subtle bg-bg-base px-3 py-2 text-sm" /></div>
        <div className="flex flex-col gap-1.5"><label htmlFor="profile-interests" className="text-xs sm:text-sm font-medium">Research interests</label><input id="profile-interests" value={interests} onChange={(e) => setInterests(e.target.value)} placeholder="Machine learning, education" className="rounded-xl border border-border-subtle bg-bg-base px-3 py-2 text-sm" /></div>
        <div className="flex flex-col gap-1.5"><label htmlFor="profile-language" className="text-xs sm:text-sm font-medium">Preferred response language</label><select id="profile-language" value={language} onChange={(e) => setLanguage(e.target.value as PreferredLanguage | "")} className="rounded-xl border border-border-subtle bg-bg-base px-3 py-2 text-sm"><option value="">Automatic</option><option value="en">English</option><option value="si">සිංහල</option><option value="ta">தமிழ்</option></select></div>
      </div></div>

      <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-border-subtle">
        {onCancel && (
          <button
            type="button"
            data-testid="profile-cancel-btn"
            onClick={onCancel}
            disabled={isSaving}
            className="px-3.5 py-2 text-xs sm:text-sm font-medium rounded-xl border border-border-subtle hover:bg-surface-pill text-text-secondary hover:text-text-primary transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
          >
            Cancel
          </button>
        )}
        <button
          type="submit"
          data-testid="profile-save-btn"
          disabled={isSaving}
          className="px-4 py-2 text-xs sm:text-sm font-medium rounded-xl bg-blue-600 hover:bg-blue-700 text-white transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50"
        >
          {isSaving ? "Saving..." : "Save"}
        </button>
      </div>
    </form>
  );
}
