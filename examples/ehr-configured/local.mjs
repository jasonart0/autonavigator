import { createNavigatorProjectAssistant, createNavigatorProjectDiscovery } from 'auto-navigator/server';
import { startEhrLocal } from '../../projects/auto-navigator/server/ehr-local.mjs';

startEhrLocal({ createNavigatorProjectAssistant, createNavigatorProjectDiscovery });
