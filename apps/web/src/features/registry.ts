import { adminFeature } from './admin';
import { authFeature } from './auth';
import { linksFeature } from './links';
import type { Feature } from './types';

export const features: readonly Feature[] = [linksFeature, adminFeature, authFeature];
