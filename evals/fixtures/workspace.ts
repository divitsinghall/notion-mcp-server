import {
  childDatabase,
  childPage,
  idFor,
  richText,
  table,
  textBlock,
  toDo,
  type PropertyValue,
  type Schema,
  type StoredBlock,
  type StoredDatabase,
  type StoredDataSource,
  type StoredPage,
  type Workspace,
} from "./build.js";

// Fernhollow is a made-up company that sells soil sensors. All names, numbers
// and events are fictional.

const HOME = "Fernhollow Team Home";

interface PageInput {
  title: string;
  parent: string;
  lastEdited: string;
  blocks: StoredBlock[];
  shared?: boolean;
}

function fieldTrialEntries(): StoredBlock[] {
  const weather = ["dry", "light rain", "overcast", "sunny", "windy"];
  const entries: StoredBlock[] = [];
  // More than 100 blocks, so reading the whole page needs a second request.
  for (let day = 1; day <= 140; day += 1) {
    let text = `Day ${day}: ${weather[day % weather.length]}. All sensors reported on schedule and no action was needed.`;
    if (day === 37) {
      text =
        "Day 37: sunny. Sensor 9 lost its signal for two hours. A loose antenna was tightened and it recovered.";
    }
    if (day === 118) {
      text =
        "Day 118: heavy rain. Sensor 14 stopped reporting after its housing flooded. It was replaced with unit 57.";
    }
    entries.push(textBlock("paragraph", text));
  }
  return entries;
}

const pageInputs: PageInput[] = [
  {
    title: "Onboarding Guide",
    parent: HOME,
    lastEdited: "2026-08-19T09:30:00.000Z",
    blocks: [
      textBlock("heading_2", "Before your first day"),
      textBlock("numbered_list_item", "Sign the contract in the HR portal."),
      textBlock(
        "numbered_list_item",
        "Send your shipping address to Priya Nair so your laptop arrives in time.",
      ),
      textBlock("heading_2", "Your first week"),
      toDo("Request a lab badge. Badges take 3 working days.", false),
      toDo("Meet your onboarding buddy.", false),
      toDo("Read the Engineering Handbook.", false),
      textBlock("callout", "Questions? Ask in the #new-starters channel."),
    ],
  },
  {
    title: "Engineering Handbook",
    parent: HOME,
    lastEdited: "2026-09-02T14:10:00.000Z",
    blocks: [
      textBlock("paragraph", "How the engineering team works."),
      textBlock("heading_2", "Code review"),
      textBlock(
        "bulleted_list_item",
        "Every change needs one approval. Firmware changes need two.",
      ),
      textBlock(
        "bulleted_list_item",
        "Reviews are due within one working day.",
      ),
    ],
  },
  {
    title: "Release Process",
    parent: "Engineering Handbook",
    lastEdited: "2026-09-08T10:00:00.000Z",
    blocks: [
      textBlock("paragraph", "Firmware releases go out on Tuesdays."),
      textBlock("numbered_list_item", "Freeze the release branch on Friday."),
      textBlock(
        "numbered_list_item",
        "Run the soak test on six bench sensors over the weekend.",
      ),
      textBlock(
        "numbered_list_item",
        "Get sign-off from Tomas Lindqvist on Monday.",
      ),
    ],
  },
  {
    title: "Rollback Steps",
    parent: "Release Process",
    lastEdited: "2026-07-21T16:45:00.000Z",
    blocks: [
      textBlock("paragraph", "Use this when a firmware release goes wrong."),
      textBlock(
        "numbered_list_item",
        "Pause the rollout in the Sprout console.",
      ),
      textBlock(
        "numbered_list_item",
        "Push the last good version to the affected sensors.",
      ),
      textBlock("numbered_list_item", "Tell support within 15 minutes."),
    ],
  },
  {
    title: "Q3 Planning",
    parent: HOME,
    lastEdited: "2026-07-03T11:20:00.000Z",
    blocks: [
      textBlock("paragraph", [
        richText("Status: "),
        richText("approved", true),
        richText(" on 3 July."),
      ]),
      textBlock("bulleted_list_item", "Budget: $48,000"),
      textBlock("bulleted_list_item", "Main goal: ship the Moss Gateway."),
      textBlock("bulleted_list_item", "Hiring: one firmware engineer."),
    ],
  },
  {
    title: "Q3 Planning (Draft)",
    parent: HOME,
    // Edited after the approved plan, so it comes first in search results.
    lastEdited: "2026-07-15T08:05:00.000Z",
    blocks: [
      textBlock("paragraph", "Old draft, kept for reference."),
      textBlock("bulleted_list_item", "Budget: $36,000"),
      textBlock("bulleted_list_item", "Main goal: redesign the mobile app."),
    ],
  },
  {
    title: "Q4 Planning",
    parent: HOME,
    lastEdited: "2026-10-01T13:00:00.000Z",
    blocks: [
      textBlock("bulleted_list_item", "Budget: $52,000"),
      textBlock("bulleted_list_item", "Main goal: open the greenhouse beta."),
    ],
  },
  {
    title: "Weekly Sync - Product",
    parent: HOME,
    lastEdited: "2026-10-12T15:00:00.000Z",
    blocks: [
      textBlock("heading_2", "12 October"),
      textBlock(
        "bulleted_list_item",
        "Beta sign-ups reached 85. Ines Okafor will email the first group.",
      ),
      textBlock("bulleted_list_item", "The pricing page moves to next sprint."),
    ],
  },
  {
    title: "Weekly Sync - Hardware",
    parent: HOME,
    lastEdited: "2026-10-13T15:00:00.000Z",
    blocks: [
      textBlock("heading_2", "13 October"),
      textBlock(
        "bulleted_list_item",
        "The new probe coating passed the salt test.",
      ),
      textBlock(
        "bulleted_list_item",
        "Battery supplier is late by two weeks. Tomas Lindqvist is looking for a second one.",
      ),
    ],
  },
  {
    title: "Travel Policy",
    parent: HOME,
    lastEdited: "2026-04-22T12:00:00.000Z",
    blocks: [
      textBlock("heading_2", "Hotels"),
      textBlock("paragraph", "Up to $180 per night in most cities."),
      textBlock("paragraph", "Up to $240 per night in London and New York."),
      textBlock("heading_2", "Flights"),
      textBlock(
        "paragraph",
        "Book economy at least 14 days ahead. Flights over 7 hours can be premium economy.",
      ),
      textBlock("heading_2", "Expenses"),
      textBlock("paragraph", "Send receipts within 30 days of the trip."),
    ],
  },
  {
    title: "Greenhouse Pilot Proposal",
    parent: HOME,
    lastEdited: "2026-02-11T10:30:00.000Z",
    blocks: [
      textBlock(
        "paragraph",
        "We propose a pilot with 40 sensors in one greenhouse. We expect to cut water use by 15%.",
      ),
    ],
  },
  {
    title: "Greenhouse Pilot Summary",
    parent: HOME,
    lastEdited: "2026-06-30T17:15:00.000Z",
    blocks: [
      textBlock("heading_2", "Result"),
      textBlock(
        "paragraph",
        "The pilot ran for 12 weeks with 48 sensors in two greenhouses. Water use fell by 22%.",
      ),
      textBlock("heading_2", "What we learned"),
      textBlock(
        "bulleted_list_item",
        "Growers checked the app in the morning and rarely later.",
      ),
      textBlock(
        "bulleted_list_item",
        "Two sensors failed because of humidity.",
      ),
    ],
  },
  {
    title: "Field Trial Log",
    parent: HOME,
    lastEdited: "2026-09-25T18:00:00.000Z",
    blocks: fieldTrialEntries(),
  },
  {
    title: "Vendor Contacts",
    parent: HOME,
    lastEdited: "2026-05-14T09:00:00.000Z",
    blocks: [
      table([
        ["Vendor", "Supplies", "Contact", "Lead time"],
        ["Brightwell Plastics", "Housings", "Maya Castellan", "3 weeks"],
        ["Corvane Cells", "Batteries", "Jonas Petrov", "6 weeks"],
        ["Tidewater Circuits", "Boards", "Lena Osei", "4 weeks"],
      ]),
    ],
  },
  {
    title: "Office Guide",
    parent: HOME,
    lastEdited: "2026-03-09T08:00:00.000Z",
    blocks: [
      textBlock("toggle", "Meeting rooms", [
        textBlock("bulleted_list_item", "Willow seats 4 people."),
        textBlock("bulleted_list_item", "Juniper seats 12 people.", [
          textBlock(
            "bulleted_list_item",
            "Juniper is the only room with a video screen.",
          ),
        ]),
      ]),
      textBlock("toggle", "Deliveries", [
        textBlock("paragraph", "The loading door closes at 16:30."),
      ]),
    ],
  },
  {
    title: "Hiring Plan",
    parent: HOME,
    lastEdited: "2026-08-05T10:00:00.000Z",
    blocks: [
      textBlock(
        "paragraph",
        "Open role: firmware engineer, starting in October.",
      ),
      textBlock("paragraph", [
        richText("Pay ranges are in "),
        richText(
          "Compensation Bands",
          false,
          `https://www.notion.so/${idFor("Compensation Bands").replaceAll("-", "")}`,
        ),
        richText("."),
      ]),
    ],
  },
  {
    title: "Compensation Bands",
    parent: HOME,
    lastEdited: "2026-08-01T10:00:00.000Z",
    blocks: [textBlock("paragraph", "Not shared with the integration.")],
    shared: false,
  },
];

const TASK_STATUSES = ["Not started", "In progress", "Blocked", "Done"];
const PEOPLE = ["Priya Nair", "Tomas Lindqvist", "Ines Okafor", "Sam Whitlock"];

const taskSchema: Schema = {
  Name: { type: "title" },
  Status: { type: "status", options: TASK_STATUSES },
  Owner: { type: "select", options: PEOPLE },
  Priority: { type: "select", options: ["High", "Medium", "Low"] },
  Due: { type: "date" },
  Estimate: { type: "number" },
};

// More than 20 rows, so the default limit does not return all of them.
const taskRows: [string, string, string, string, string | null, number][] = [
  [
    "Order replacement probes",
    "In progress",
    PEOPLE[1],
    "High",
    "2026-10-20",
    1,
  ],
  [
    "Write beta welcome email",
    "In progress",
    PEOPLE[2],
    "High",
    "2026-10-16",
    2,
  ],
  [
    "Update privacy notice",
    "Not started",
    PEOPLE[0],
    "Medium",
    "2026-10-30",
    3,
  ],
  ["Fix pairing timeout", "Blocked", PEOPLE[3], "High", "2026-10-19", 5],
  ["Calibrate bench sensors", "Done", PEOPLE[1], "Medium", "2026-09-28", 2],
  ["Draft pricing page", "Not started", PEOPLE[2], "Medium", "2026-11-04", 3],
  ["Replace lab fridge", "Done", PEOPLE[0], "Low", "2026-08-31", 1],
  ["Review battery quotes", "In progress", PEOPLE[1], "High", "2026-10-22", 2],
  ["Archive old dashboards", "Done", PEOPLE[3], "Low", "2026-09-10", 1],
  ["Add humidity alerts", "In progress", PEOPLE[3], "High", "2026-10-27", 8],
  ["Plan customer interviews", "Done", PEOPLE[2], "Medium", "2026-09-18", 2],
  ["Rename sensor models", "Not started", PEOPLE[2], "Low", null, 1],
  ["Renew office insurance", "Done", PEOPLE[0], "High", "2026-09-01", 1],
  ["Test salt resistance", "Done", PEOPLE[1], "High", "2026-10-09", 5],
  [
    "Upgrade build machine",
    "Not started",
    PEOPLE[3],
    "Medium",
    "2026-11-12",
    3,
  ],
  ["Translate setup guide", "Blocked", PEOPLE[2], "Medium", "2026-11-02", 5],
  ["Book trade show booth", "Done", PEOPLE[0], "Medium", "2026-07-15", 1],
  [
    "Measure battery drain",
    "In progress",
    PEOPLE[1],
    "Medium",
    "2026-10-29",
    5,
  ],
  ["Clean up feature flags", "Not started", PEOPLE[3], "Low", null, 2],
  ["Collect grower quotes", "Done", PEOPLE[2], "Low", "2026-08-20", 2],
  ["Set up spare gateway", "Done", PEOPLE[3], "Medium", "2026-09-22", 3],
  ["Print safety labels", "Not started", PEOPLE[0], "High", "2026-10-26", 1],
  ["Certify radio module", "Blocked", PEOPLE[1], "High", "2026-11-20", 8],
  ["Refresh help articles", "Not started", PEOPLE[2], "Low", "2026-12-04", 3],
  ["Audit admin accounts", "Done", PEOPLE[3], "High", "2026-09-30", 2],
  ["Schedule fire drill", "In progress", PEOPLE[0], "Low", "2026-10-28", 1],
];

const equipmentSchema: Schema = {
  Item: { type: "title" },
  Location: {
    type: "select",
    options: ["Lab", "Greenhouse", "Warehouse", "Office"],
  },
  Quantity: { type: "number" },
  Calibrated: { type: "checkbox" },
  Tags: {
    type: "multi_select",
    options: ["electronics", "tools", "safety", "furniture"],
  },
  Notes: { type: "rich_text" },
};

const equipmentRows: [string, string, number, boolean, string[], string][] = [
  ["Soil probe kit", "Greenhouse", 12, true, ["electronics"], ""],
  ["Humidity chamber", "Lab", 1, true, ["electronics"], "Book it a day ahead."],
  ["Soldering station", "Lab", 3, false, ["tools", "electronics"], ""],
  ["Safety goggles", "Lab", 20, false, ["safety"], "Spare pairs in drawer 2."],
  ["Water flow meter", "Greenhouse", 4, false, ["electronics"], "Due in May."],
  ["Hand trowel", "Greenhouse", 9, false, ["tools"], ""],
  ["Pallet jack", "Warehouse", 2, false, ["tools"], ""],
  [
    "Label printer",
    "Warehouse",
    1,
    false,
    ["electronics"],
    "Uses 62 mm rolls.",
  ],
  ["Standing desk", "Office", 14, false, ["furniture"], ""],
  ["First aid kit", "Office", 3, false, ["safety"], "Checked every quarter."],
];

const incidentSchema: Schema = {
  Title: { type: "title" },
  Severity: { type: "select", options: ["Critical", "Major", "Minor"] },
  Resolved: { type: "checkbox" },
  Date: { type: "date" },
};

const projectSchema: Schema = {
  Project: { type: "title" },
  Lead: { type: "select", options: PEOPLE },
  Finished: { type: "date" },
  Budget: { type: "number" },
};

const activeProjectRows: [string, string, string | null, number][] = [
  ["Greenhouse Beta", PEOPLE[2], null, 30000],
  ["Probe Coating", PEOPLE[1], null, 12000],
];

const archivedProjectRows: [string, string, string | null, number][] = [
  ["Moss Gateway", PEOPLE[3], "2026-09-15", 41000],
  ["Clover App Redesign", PEOPLE[2], "2025-11-28", 27500],
  ["Fern Probe Mark 1", PEOPLE[1], "2025-06-13", 18000],
];

const DATABASE_EDITED = "2026-10-05T09:00:00.000Z";

function createDatabase(title: string): StoredDatabase {
  return {
    id: idFor(`database ${title}`),
    title,
    parentPageId: idFor(HOME),
    lastEdited: DATABASE_EDITED,
  };
}

function createDataSource(
  name: string,
  database: StoredDatabase,
  schema: Schema,
): StoredDataSource {
  return {
    id: idFor(`data source ${name}`),
    name,
    databaseId: database.id,
    lastEdited: DATABASE_EDITED,
    schema,
  };
}

/** Turns lists of values into pages. Values follow the order of the schema. */
function createRows(
  source: StoredDataSource,
  rows: PropertyValue[][],
): StoredPage[] {
  const names = Object.keys(source.schema);
  return rows.map((row, index) => {
    const values: Record<string, PropertyValue> = {};
    names.forEach((name, column) => {
      values[name] = row[column];
    });
    const title = String(row[0]);
    const minutes = String(index).padStart(2, "0");
    return {
      id: idFor(`row ${source.name} ${title}`),
      title,
      parent: {
        type: "data_source_id",
        data_source_id: source.id,
        database_id: source.databaseId,
      },
      lastEdited: `2026-10-02T08:${minutes}:00.000Z`,
      shared: true,
      blocks: [],
      values,
    };
  });
}

/** Builds a new copy each time, so changes never reach another run. */
export function createWorkspace(): Workspace {
  const pages: StoredPage[] = pageInputs.map((input) => ({
    id: idFor(input.title),
    title: input.title,
    parent: { type: "page_id", page_id: idFor(input.parent) },
    lastEdited: input.lastEdited,
    shared: input.shared ?? true,
    blocks: [...input.blocks],
  }));

  const tasks = createDatabase("Tasks");
  const equipment = createDatabase("Equipment");
  const incidents = createDatabase("Incident Log");
  const projects = createDatabase("Projects");
  const databases = [tasks, equipment, incidents, projects];

  const taskSource = createDataSource("Tasks", tasks, taskSchema);
  const equipmentSource = createDataSource(
    "Equipment",
    equipment,
    equipmentSchema,
  );
  const incidentSource = createDataSource(
    "Incident Log",
    incidents,
    incidentSchema,
  );
  const activeSource = createDataSource(
    "Active Projects",
    projects,
    projectSchema,
  );
  const archivedSource = createDataSource(
    "Archived Projects",
    projects,
    projectSchema,
  );

  const home: StoredPage = {
    id: idFor(HOME),
    title: HOME,
    parent: { type: "workspace", workspace: true },
    lastEdited: "2026-09-15T09:00:00.000Z",
    shared: true,
    blocks: [
      textBlock("paragraph", "Start here to find team pages and databases."),
      ...databases.map((item) => childDatabase(item.id, item.title)),
    ],
  };
  pages.unshift(home);

  // Each page is listed as a block on its parent, as in Notion.
  for (const input of pageInputs) {
    const parent = pages.find((page) => page.title === input.parent);
    if (parent !== undefined && input.shared !== false) {
      parent.blocks.push(childPage(idFor(input.title), input.title));
    }
  }

  return {
    pages: [
      ...pages,
      ...createRows(taskSource, taskRows),
      ...createRows(equipmentSource, equipmentRows),
      ...createRows(activeSource, activeProjectRows),
      ...createRows(archivedSource, archivedProjectRows),
    ],
    databases,
    dataSources: [
      taskSource,
      equipmentSource,
      incidentSource,
      activeSource,
      archivedSource,
    ],
  };
}
