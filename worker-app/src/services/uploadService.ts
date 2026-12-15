import type { Submission } from '../types/domain';
import { sleep } from '../utils/id';

export interface UploadResult {
  uploadedAt: string;
  simulated: boolean;
}

/**
 * MOCK upload. Later: multipart POST /submissions with the photo and metadata; the server
 * stamps the trusted upload time and runs geofence / timestamp checks.
 */
export const uploadService = {
  async upload(submission: Submission): Promise<UploadResult> {
    void submission;
    await sleep(800 + Math.random() * 800);
    if (Math.random() < 0.05) throw new Error('Upload failed (simulated network error)');
    return { uploadedAt: new Date().toISOString(), simulated: true };
  },
};
