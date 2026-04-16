/**
 * Danh sách biệt danh cố định + email đoán theo pattern ten.ho@domain
 * (có thể sai vài chỗ — sync Graph sẽ ghi đè nếu tìm được user khớp).
 */
export const DEFAULT_EMAIL_DOMAIN = 'netko-solution.com';

export type NicknameSeed = {
  nickname: string;
  /** local-part@domain — đoán từ pattern, không đảm bảo đúng 100% */
  guessedEmail: string;
};

/** Thứ tự khớp danh sách user: HaiPV … LanNT */
export const NICKNAME_SEEDS: NicknameSeed[] = [
  { nickname: 'HaiPV', guessedEmail: 'hai.pham@netko-solution.com' },
  { nickname: 'ChienGV', guessedEmail: 'chien.vu@netko-solution.com' },
  { nickname: 'ThanhNT', guessedEmail: 'thanh.nguyen@netko-solution.com' },
  { nickname: 'DuongNT', guessedEmail: 'duong.nguyen@netko-solution.com' },
  { nickname: 'BienHG', guessedEmail: 'bien.hoang@netko-solution.com' },
  { nickname: 'LongNH', guessedEmail: 'long.nguyen@netko-solution.com' },
  { nickname: 'HuongPTT', guessedEmail: 'huong.pham@netko-solution.com' },
  { nickname: 'LyTH', guessedEmail: 'ly.thanh@netko-solution.com' },
  { nickname: 'ThaoPT', guessedEmail: 'thao.pham@netko-solution.com' },
  { nickname: 'LocNT', guessedEmail: 'loc.nguyen@netko-solution.com' },
  { nickname: 'TrungPV', guessedEmail: 'trung.pham@netko-solution.com' },
  { nickname: 'NguyenNP', guessedEmail: 'nguyen.pham@netko-solution.com' },
  { nickname: 'HieuQDT', guessedEmail: 'hieu.duong@netko-solution.com' },
  { nickname: 'LanNT', guessedEmail: 'lan.nguyen@netko-solution.com' },
];
