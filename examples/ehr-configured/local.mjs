import { createNavigatorProjectAssistant, createNavigatorProjectDiscovery } from 'auto-navigator/server';
import { startEhrLocal } from './ehr-local.mjs';

startEhrLocal({ createNavigatorProjectAssistant, createNavigatorProjectDiscovery });
