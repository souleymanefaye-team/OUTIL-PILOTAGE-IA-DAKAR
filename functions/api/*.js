// src/index.js — point d'entrée Worker
import * as login from "../functions/api/login.js";
import * as logout from "../functions/api/logout.js";
import * as session from "../functions/api/session.js";
import * as indicators from "../functions/api/indicators.js";
import * as data from "../functions/api/data.js";
import * as ief from "../functions/api/ief.js";
import * as etab from "../functions/api/etab.js";
import * as dipe from "../functions/api/dipe.js";
import * as version from "../functions/api/version.js";
import * as comptes from "../functions/api/comptes.js";
import * as settings from "../functions/api/settings.js";
import * as modeles from "../functions/api/modeles.js";
import * as sessions from "../functions/api/sessions.js";
import * as acces from "../functions/api/acces.js";
import * as audit from "../functions/api/audit.js";
import * as notifications from "../functions/api/notifications.js";
import * as annee from "../functions/api/annee.js";
import * as restaurer from "../functions/api/restaurer.js";
import * as diagnostic from "../functions/api/diagnostic.js";

const ROUTES = {
  "/api/login": login,  "/api/logout": logout,  "/api/session": session,
  "/api/me": session,                       // alias hérité
  "/api/indicators": indicators,  "/api/data": data,  "/api/dipe": dipe,
  "/api/version": version,
  "/api/comptes": comptes,  "/api/users": comptes,  "/api/utilisateurs": comptes,
  "/api/settings": settings,  "/api/modeles": modeles,  "/api/sessions": sessions,
  "/api/acces": acces,  "/api/audit": audit,
  "/api/notifications/apercu": notifications,
  "/api/annee/ouvrir": annee,
  "/api/restaurer": restaurer,  "/api/diagnostic": diagnostic
};

// Routes dynamiques : /api/ief/:id, /api/etab/:id, /api/dipe/:id
const DYNAMIC = [
  { prefix: "/api/ief/",  mod: ief },
  { prefix: "/api/etab/", mod: etab },
  { prefix: "/api/dipe/", mod: dipe }
];
