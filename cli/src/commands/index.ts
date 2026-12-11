// Importing this module registers every command handler (see cli.ts).
import { handlers } from "../cli.ts";
import { eventsCommand } from "./events.ts";
import { forwardCommand } from "./forward.ts";
import { inboxesCommand } from "./inboxes.ts";
import { loginCommand } from "./login.ts";
import { tailCommand } from "./tail.ts";

handlers.login = loginCommand;
handlers.inboxes = inboxesCommand;
handlers.events = eventsCommand;
handlers.tail = tailCommand;
handlers.forward = forwardCommand;
