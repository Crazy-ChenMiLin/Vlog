export type AdminProductItem = {
  id: string;
  title: string;
  creatorId: string;
  authorNickname: string;
  status: string;
  visible: string;
  publishTime?: string | null;
  createTime?: string | null;
};

export type AdminProductPage = {
  items: AdminProductItem[];
  total: number;
  page: number;
  size: number;
};
