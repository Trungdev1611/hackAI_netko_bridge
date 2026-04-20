export function escapeHtml(s: string): string {
    return s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }


 export const MESSAGE_TONE_OPTIONS: {
    key: MessageToneKey;
    label: string;
    description: string;
  }[] = [
    { key: 'energetic', label: 'Năng lượng cao', description: 'Hào hứng, khích lệ, giàu emoji.' },
    { key: 'snappy', label: 'Trẻ trung ngắn gọn', description: 'Súc tích, nhanh, thân thiện.' },
    { key: 'professional', label: 'Chuyên nghiệp tích cực', description: 'Chỉn chu, rõ ràng, vẫn tích cực.' },
    { key: 'funny', label: 'Hài hước', description: 'Vui nhộn, dí dỏm, vẫn rõ ràng công việc.' },
  ];

  export type MessageToneKey = 'energetic' | 'snappy' | 'professional' | 'funny';