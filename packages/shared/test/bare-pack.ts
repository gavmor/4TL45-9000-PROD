import real from "../../../content-packs/generic/pack.json" with { type: "json" };

/** The generic pack's numbers as a pack that names no skill: the free-text paths a pack without a catalog takes. */
export default { ...real, skills: [], classes: real.classes.map((c) => ({ ...c, skills: { ...c.skills, fixed: c.skills.fixed.map((f) => ({ ...f, skillId: null })) } })) };
