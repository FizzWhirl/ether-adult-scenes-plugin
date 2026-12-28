// Every task the Background work job runs, in the order the job reads their wants and the Status
// page lists them. A new kind of background work is a task added here, never a job of its own.

// @marketplace import { reviewTask } from "../editions/marketplace.ts";
import { catalogueTask } from "../catalogue/work-task.ts";
import { performersTask } from "../catalogue/performers-task.ts";
import { localScanTask } from "../local/work-task.ts";
import { packFavouritesTask, preparedAheadTask } from "../playback/queue-tasks.ts";
import { feedTask, recheckTask } from "../playback/work-tasks.ts";
import { wordsTask } from "../words/work-task.ts";
import type { Task } from "./task.ts";

// @full-only
export const TASKS: readonly Task[] = [catalogueTask, feedTask, recheckTask, performersTask, localScanTask, preparedAheadTask, packFavouritesTask, wordsTask];
// @end-full
// @marketplace export const TASKS: readonly Task[] = [reviewTask, catalogueTask, feedTask, recheckTask, performersTask, localScanTask, preparedAheadTask, packFavouritesTask, wordsTask];
