import { common } from "./id/common";
import { nav } from "./id/nav";
import { catalog } from "./id/catalog";
import { course } from "./id/course";
import { lesson } from "./id/lesson";
import { pass } from "./id/pass";
import { events } from "./id/events";
import { blog } from "./id/blog";
import { account } from "./id/account";
import { legal } from "./id/legal";
import { creator } from "./id/creator";
import { admin } from "./id/admin";

/** Indonesian: the reference language. Add new keys here first, then in ./en.ts. */
export const id = { common, nav, catalog, course, lesson, pass, events, blog, account, legal, creator, admin } as const;
