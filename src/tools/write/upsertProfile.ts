/**
 * Upsert Profile Tool
 *
 * Create or update profile.json with validation.
 *
 * Per plan:
 * - Write tool (requires approval)
 * - Validates against profile.schema.json contract
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { wrapToolOutput } from "../../harness/toolWrapper";
import type { Profile, ToolOutput } from "../../types/index";
import { PROFILE_PATH } from "../../config/paths";
import { validateProfile } from "../read/getProfile";

export interface UpsertProfileInput {
  /** Partial profile fields to upsert (merged with existing) */
  profile: Partial<Profile>;
  /** If true, replace entire profile instead of merging */
  replace?: boolean;
}

export interface UpsertProfileResult extends ToolOutput {
  success: boolean;
  profile: Profile | null;
  validation_errors: string[];
  error: string | null;
  changes: string[];
}

/**
 * Create or update profile
 *
 * Merges provided fields with existing profile (unless replace=true).
 * Validates the resulting profile before saving.
 */
export function upsertProfile(input: UpsertProfileInput): UpsertProfileResult {
  const operation = "upsert_profile";
  const changes: string[] = [];

  // Load existing profile if it exists
  let existingProfile: Partial<Profile> = {};
  if (existsSync(PROFILE_PATH)) {
    try {
      existingProfile = JSON.parse(readFileSync(PROFILE_PATH, "utf-8")) as Partial<Profile>;
    } catch {
      existingProfile = {};
    }
  }

  // Merge or replace
  let newProfile: Partial<Profile>;
  if (input.replace) {
    newProfile = { ...input.profile };
    changes.push("Replaced entire profile");
  } else {
    // Deep merge for address
    const mergedIndirizzo = input.profile.indirizzo
      ? { ...existingProfile.indirizzo, ...input.profile.indirizzo }
      : existingProfile.indirizzo;

    newProfile = {
      ...existingProfile,
      ...input.profile,
      indirizzo: mergedIndirizzo,
    };

    // Track what changed
    for (const key of Object.keys(input.profile) as Array<keyof Profile>) {
      if (key === "indirizzo") {
        if (input.profile.indirizzo) {
          for (const addrKey of Object.keys(input.profile.indirizzo)) {
            changes.push(`Updated indirizzo.${addrKey}`);
          }
        }
      } else {
        const oldVal = existingProfile[key];
        const newVal = input.profile[key];
        if (oldVal !== newVal) {
          changes.push(`Updated ${key}: ${oldVal ?? "(empty)"} → ${newVal}`);
        }
      }
    }
  }

  // Add schema reference (using object spread to avoid type errors)
  const profileWithSchema = {
    $schema: "./profile.schema.json",
    ...newProfile,
  };

  // Validate before saving
  const validationErrors = validateProfile(newProfile as Profile);

  // Even if there are validation errors, we save the profile
  // This allows incremental updates. The readiness check will show what's missing.

  // Ensure directory exists
  const dir = dirname(PROFILE_PATH);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
  }

  try {
    writeFileSync(PROFILE_PATH, JSON.stringify(profileWithSchema, null, 2));

    const result: Omit<UpsertProfileResult, "_result_id"> = {
      success: true,
      profile: newProfile as Profile,
      validation_errors: validationErrors,
      error: null,
      changes: changes.length > 0 ? changes : ["No changes detected"],
    };
    return wrapToolOutput(operation, { fields_updated: Object.keys(input.profile) }, result);
  } catch (err) {
    const result: Omit<UpsertProfileResult, "_result_id"> = {
      success: false,
      profile: null,
      validation_errors: validationErrors,
      error: `Failed to write profile: ${err}`,
      changes: [],
    };
    return wrapToolOutput(operation, { fields_updated: Object.keys(input.profile) }, result);
  }
}

