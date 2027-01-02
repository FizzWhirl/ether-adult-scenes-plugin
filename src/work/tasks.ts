// Every task the Background work job runs, in the order the job reads their wants and the Status
// page lists them. A new kind of background work is a task added here, never a job of its own.

import { sceneIndexTask } from "../catalogue/index-task.ts";
import { directoryTask } from "../directory/task.ts";
import { lateScenesTask } from "../catalogue/late-task.ts";
import { catalogueTask, javStashSyncTask } from "../catalogue/work-task.ts";
import { typeTagsTask } from "../catalogue/type-tags-task.ts";
import { picturesTask } from "../javstash/covers-task.ts";
import { fetchAheadTask } from "../lookups/fetch-ahead.ts";
import { namesTask } from "../javstash/names-task.ts";
import { javStashIndexTask } from "../javstash/index-task.ts";
import { peoplePicturesTask } from "../javstash/people-task.ts";
import { localScanTask } from "../local/work-task.ts";
import { packFavouritesTask, preparedAheadTask } from "../playback/queue-tasks.ts";
import { feedTask, recheckTask } from "../playback/work-tasks.ts";
import { removalTask } from "../rolling-window/removal.ts";
import { javStashHistoryTask, stashDbHistoryTask } from "../stashdb/history.ts";
import { thePornDBHistoryTask } from "../theporndb/history.ts";
import { thePornDBIndexTask } from "../theporndb/index-task.ts";
import { thePornDBMergeTask } from "../theporndb/merge.ts";
import { thePornDBTask } from "../theporndb/on-demand.ts";
import { stashDbLookupTask } from "../stashdb/lookups.ts";
import { thePornDBPopularTask } from "../theporndb/popular-task.ts";
import { thePornDBSyncTask } from "../theporndb/sync.ts";
import { thePornDBWideningTask } from "../theporndb/widening.ts";
import { vrListsTask } from "../vr/lists-task.ts";
import { wordsTask } from "../words/work-task.ts";
import type { Task } from "./task.ts";

export const TASKS: readonly Task[] = [catalogueTask, javStashSyncTask, sceneIndexTask, thePornDBIndexTask, javStashIndexTask, thePornDBSyncTask, thePornDBMergeTask, thePornDBTask, stashDbLookupTask, fetchAheadTask, picturesTask, peoplePicturesTask, namesTask, typeTagsTask, directoryTask, vrListsTask, feedTask, recheckTask, localScanTask, preparedAheadTask, packFavouritesTask, thePornDBWideningTask, thePornDBPopularTask, thePornDBHistoryTask, stashDbHistoryTask, javStashHistoryTask, removalTask, wordsTask, lateScenesTask];
