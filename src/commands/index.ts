import { setlogchannel } from './admin.js';
import { chats, deletechat, newchat, presets, savepreset } from './chats.js';
import {
  continueCommand,
  deletemessage,
  editmessage,
  forgetchat,
  refresh,
  typeforchar,
} from './conversation.js';
import { ping } from './ping.js';
import {
  character,
  charactername,
  gender,
  instructions,
  messagelength,
  myname,
  personality,
} from './settings.js';
import { exportCommand, importCommand } from './transfer.js';
import type { Command } from './types.js';

export const commands: Command[] = [
  ping,
  character,
  myname,
  gender,
  messagelength,
  charactername,
  personality,
  instructions,
  continueCommand,
  refresh,
  typeforchar,
  editmessage,
  deletemessage,
  forgetchat,
  setlogchannel,
  newchat,
  chats,
  deletechat,
  savepreset,
  presets,
  exportCommand,
  importCommand,
];

export const commandsByName = new Map(commands.map((command) => [command.data.name, command]));

export type { Command };
