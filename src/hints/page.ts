// The Stremio addons page: the Owner adds an addon by its address, sees whether it works, and removes
// it. Ether has them approve each new site, with a button on the plugin's Overview tab.

import { actionValues, type ActionResult } from "../actions.ts";
import type { Host } from "../host.ts";
import { linked, otherPages, PAGES_PANEL, row, rowColumns, type LinkedRow, type PageRow } from "../status/view.ts";
import { addBase, baseOf, enteredBases, MOST_ADDONS, removeBase } from "./entered.ts";
import { askAddon, hostOf, providerStates, type ProviderState } from "./providers.ts";

export const ADDONS_PAGE = "/ether/view/stremio-addons";
export const ADDON_ADD_ACTION = "addon-add";
export const ADDON_REMOVE_ACTION = "addon-remove";
/** A view has 2 s in all. */
const VIEW_ASKS_MS = 1200;

const listPanel = (waiting: boolean) => ({
  kind: "panel",
  title: "$t:addonsListPanel",
  blocks: [
    {
      kind: "table",
      variant: "app",
      rows: { $: "addons" },
      rowKey: { $: "key" },
      columns: [
        ...rowColumns("$t:addonsName", waiting),
        { header: "$t:addonsRemove", srOnlyHeader: true, cell: { kind: "widget", widget: "ether.actionButton", props: { label: "$t:addonsRemove", action: ADDON_REMOVE_ACTION, params: { address: { $: "key" } }, variant: "outline" } } },
      ],
    },
  ],
}) as const;

/** In a `repeat` keyed by what is added, so that the box is empty again once an addon is. */
const ADD_PANEL = {
  kind: "panel",
  title: "$t:addonsAddPanel",
  blocks: [
    {
      kind: "repeat",
      items: { $: "form" },
      itemKey: { $: "key" },
      blocks: [
        {
          kind: "widget",
          widget: "ether.settingsForm",
          props: { action: ADDON_ADD_ACTION, submitLabel: "$t:addonsAdd", values: { $: "values" }, groups: [{ fields: [{ key: "address", label: "$t:addonsAddress", kind: "text", placeholder: "$t:addonsAddressHint" }] }] },
        },
      ],
    },
  ],
} as const;

const specOf = (addons: LinkedRow[]) =>
  ({
    specVersion: 1,
    layout: "detail",
    header: [{ kind: "page-header", title: "$t:addonsTitle", description: "$t:addonsDescription" }],
    body: [ADD_PANEL, ...(addons.length > 0 ? [listPanel(addons.some((one) => one.href !== ""))] : []), PAGES_PANEL],
  }) as const;

export interface AddonsPage {
  spec: ReturnType<typeof specOf>;
  data: { addons: LinkedRow[]; form: { key: string; values: { address: string } }[]; pages: PageRow[] };
}

export async function addonsPage(host: Host, now = Date.now()): Promise<AddonsPage> {
  const bases = await enteredBases(host);
  const addons = (await providerStates(host, bases, now, VIEW_ASKS_MS)).map(stateRow);
  return { spec: specOf(addons), data: { addons, form: [{ key: `after-${bases.length}`, values: { address: "" } }], pages: otherPages("addons") } };
}

/** Ether has a button for a site by name, and none for an IP address of the home network, which the Owner types. */
const approvedWhere = (base: string): string => (/^[\d.:]+$|^\[/.test(hostOf(base)) ? "under Approved addresses on the Settings tab" : "on the Overview tab");

function stateRow(state: ProviderState): LinkedRow {
  const { base } = state;
  const name = state.is === "ready" || state.is === "useless" ? `${state.provider.label} (${hostOf(base)})` : hostOf(base);
  switch (state.is) {
    case "ready": {
      const { byScene, packs, lists } = state.provider;
      const has = [byScene ? "Scenes" : "", packs ? "Packs" : "", lists.length > 0 ? "new releases" : ""].filter(Boolean);
      return linked(row(base, name, `Working: has ${has.join(", ")}`, "positive"), null);
    }
    case "waiting":
      return linked(row(base, name, `Waiting for you to approve its site ${approvedWhere(base)}`, "warning"), "setup");
    case "useless":
      return linked(row(base, name, "Has nothing this plugin can read", "warning"), null);
    case "none":
      return linked(row(base, name, "No Stremio addon is at this address", "negative"), null);
    case "down":
      return linked(row(base, name, "Not answering; it is asked again later", "warning"), null);
  }
}

const said = (text: string, kind: ActionResult["toast"]["kind"] = "error"): ActionResult => ({ toast: { text, kind }, ...(kind === "error" ? {} : { refresh: true }) });

/** Adds the address, unless what answers there is of no use. Asking it is what has Ether offer its site for approval. */
export async function addAddonAction(host: Host, body: unknown, now = Date.now()): Promise<ActionResult> {
  const base = baseOf(String(actionValues(body).address ?? ""));
  if (base === null) return said("That is not a web address. Copy the one Stremio installs the addon from.");
  const bases = await enteredBases(host);
  if (bases.includes(base)) return said("That addon is already added.");
  if (bases.length >= MOST_ADDONS) return said(`At most ${MOST_ADDONS} addons can be added. Remove one first.`);
  const state = await askAddon(host, base, now);
  if (state.is === "none") return said(`No Stremio addon is at that address on ${hostOf(base)}.`);
  if (state.is === "useless") return said(`${state.provider.label} has nothing this plugin can read.`);
  await addBase(host, base);
  if (state.is === "ready") return said(`${state.provider.label} is added.`, "success");
  if (state.is === "waiting") return said(`Added. Now approve ${hostOf(base)} ${approvedWhere(base)}.`, "info");
  return said(`Added, but ${hostOf(base)} is not answering now.`, "info");
}

export async function removeAddonAction(host: Host, body: unknown): Promise<ActionResult> {
  const base = String(actionValues(body).address ?? "");
  await removeBase(host, base);
  return said(`${hostOf(base)} is removed.`, "success");
}
