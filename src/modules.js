/** Registration order = update order. Add new modules HERE (one line each). */
import world from './world/world.js';
import render from './render/render.js';
import player from './player/player.js';
import combat from './combat/combat.js';
import monsters from './monsters/monsters.js';
import arg from './arg/arg.js';
import audio from './audio/audio.js';
import ui from './ui/ui.js';
export const MODULES = [world, player, combat, monsters, arg, audio, render, ui];
