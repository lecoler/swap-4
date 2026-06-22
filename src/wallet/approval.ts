// Swap 授权统一使用 uint256.max，避免用户每次按实际交易数量重复授权。
export const MAX_UINT256_APPROVAL = (1n << 256n) - 1n;
