import { config } from './config.server.ts';
import { LibreHours } from './timesheet/librehours.ts';
import type { Timesheet } from './timesheet/types.ts';

export const timesheet: Timesheet = new LibreHours(config.libreHoursUrl, config.libreHoursToken);
