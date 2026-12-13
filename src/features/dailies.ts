import { MODULE_ID } from "../constants";
import { CharacterPF2e } from "foundry-helpers";


const feats = [
  { name: "Recognize Spell", uuid: "Compendium.pf2e.feats-srd.Item.MjQyTcV8Jiv1Jtln", minLevel: 1 },
  { name: "Trick Magic Item", uuid: "Compendium.pf2e.feats-srd.Item.uR62fVC9FyQAMCO1", minLevel: 1 },
  { name: "Vicious Critique", uuid: "Compendium.pf2e.feats-srd.Item.CwGMDf0akn0VbNPb", minLevel: 2 },
  { name: "Bon Mot", uuid: "Compendium.pf2e.feats-srd.Item.0GF2j54roPFIDmXf", minLevel: 1 },
  { name: "No Cause for Alarm", uuid: "Compendium.pf2e.feats-srd.Item.6ON8DjFXSMITZleX", minLevel: 1 },
  { name: "Battle Medicine", uuid: "Compendium.pf2e.feats-srd.Item.wYerMk6F1RZb0Fwt", minLevel: 1 },
  { name: "Comical Recovery", uuid: "Compendium.pf2e.feats-srd.Item.S4emcZI9KsvCjSvF", minLevel: 1 },
  { name: "Spit-take", uuid: "Compendium.pf2e.feats-srd.Item.ZKNQfZkJAKTrrbnp", minLevel: 1 },
  { name: "Distracting Performance", uuid: "Compendium.pf2e.feats-srd.Item.4UXyMtXLaOxuH6Js", minLevel: 2 },
  { name: "Distracting Pratfall", uuid: "Compendium.pf2e.feats-srd.Item.81QUajz7ztbVayKK", minLevel: 2 },
  { name: "Juggle", uuid: "Compendium.pf2e.feats-srd.Item.AYb8PmGJ37HwIMwj", minLevel: 2 },
  { name: "Survey Wildlife", uuid: "Compendium.pf2e.feats-srd.Item.tGIXuk0XeWmG04CX", minLevel: 2 },
  { name: "Battle Planner", uuid: "Compendium.pf2e.feats-srd.Item.qvLcZGsV0HP2O0CG", minLevel: 3 },
  { name: "Influence Nature", uuid: "Compendium.pf2e.feats-srd.Item.f5JOSyW1tKMpz6hU", minLevel: 5 },
  { name: "Break Curse", uuid: "Compendium.pf2e.feats-srd.Item.zGrUu3dUtqHrqGuo", minLevel: 7 },
  { name: "Battle Prayer", uuid: "Compendium.pf2e.feats-srd.Item.nBlzWZnmYuFHrMyV", minLevel: 7 },
  { name: "Evangelize", uuid: "Compendium.pf2e.feats-srd.Item.YgbcLfAEdi4xxvX5", minLevel: 7 },
  { name: "Skeptic's Defense", uuid: "Compendium.pf2e.feats-srd.Item.Jk9XEMfMXoPT0ua2", minLevel: 7 },
  { name: "Consult the Spirits", uuid: "Compendium.pf2e.feats-srd.Item.fvYwsHM9O1twQa5N", minLevel: 7 },
  { name: "Disturbing Knowledge", uuid: "Compendium.pf2e.feats-srd.Item.hkSuxXOc9qBleJbd", minLevel: 7 },
  { name: "Legendary Negotiation", uuid: "Compendium.pf2e.feats-srd.Item.A0TNeMNvyY8QpmLz", minLevel: 15 },
  { name: "Scare to Death", uuid: "Compendium.pf2e.feats-srd.Item.mZttsiWl1ql5NvrH", minLevel: 15 }
];

const devoutsAwakenedAbility = {
  key: "devouts-awakened-ability",
  condition: (actor: CharacterPF2e) => 
    actor.level >= 5 &&
    actor.itemTypes.feat.some(f => f.slug === "mr-devouts-awakened-ability"),
  label: "Devout’s Awakened Ability",
  rows: (actor: CharacterPF2e) => {
    const actorLevel = actor.level;
    const availableFeats = feats.filter(feat => 
      actorLevel >= feat.minLevel && 
      !actor.items.some(item => item.uuid === feat.uuid)
    );

    if (availableFeats.length === 0) return [];

    const options = availableFeats.map(feat => ({
      value: feat.uuid,
      label: feat.name
    }));

    return [
      {
        type: "select",
        slug: "selectedFeat",
        label: "Select an activity",
        options: options
      }
    ];
  },
  process: async ({ rows, addFeat, messages }) => {
    const selectedUuid = rows.selectedFeat;
    if (selectedUuid) {
      const feat = await fromUuid(selectedUuid);
      if (feat) {
        addFeat(feat.toObject(), undefined, true);
        messages.add("feats", { uuid: feat.uuid, label: feat.name });
      }
    }
  }
};

Hooks.once("ready", () => {
  if (game.dailies?.api?.registerCustomDailies) {
    game.dailies.api.registerCustomDailies([devoutsAwakenedAbility]);
    // console.log(`${MODULE_ID} | Devout’s Awakened Ability registered via API.`);
  } else {
    console.error(`${MODULE_ID} | PF2e Dailies API not found. Custom daily not registered.`);
  }
});