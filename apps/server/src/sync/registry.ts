import { assetCommands } from '../domain/assets';
import type { CommandRegistry } from './engine';

export const registry: CommandRegistry = {
  ...assetCommands,
};
