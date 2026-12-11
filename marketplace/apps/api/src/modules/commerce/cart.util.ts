import { randomBytes } from 'crypto';
export { normaliseCode } from '../../common/util';
export const randomTokenSafe = (): string => randomBytes(24).toString('hex');
