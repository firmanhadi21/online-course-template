import type { Shape } from "./shape";
import type { id } from "./id";
import { common } from "./en/common";
import { nav } from "./en/nav";
import { catalog } from "./en/catalog";
import { course } from "./en/course";
import { lesson } from "./en/lesson";
import { pass } from "./en/pass";
import { events } from "./en/events";
import { blog } from "./en/blog";
import { account } from "./en/account";
import { legal } from "./en/legal";
import { creator } from "./en/creator";
import { admin } from "./en/admin";

export const en: Shape<typeof id> = { common, nav, catalog, course, lesson, pass, events, blog, account, legal, creator, admin };
