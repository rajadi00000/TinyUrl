import type { SessionDto, SignInRequest, SignUpRequest } from '@app/contracts';
import { apiRequest } from '../../shared/api/client';

export const authApi = {
  signIn: (input: SignInRequest) => apiRequest<SessionDto>('/auth/sign-in', { method: 'POST', body: input }),
  signUp: (input: SignUpRequest) => apiRequest<SessionDto>('/auth/sign-up', { method: 'POST', body: input }),
};
