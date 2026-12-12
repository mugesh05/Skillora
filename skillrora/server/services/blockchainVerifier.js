// blockchainVerifier.js
// Service to verify cryptocurrency escrow payments on supported testnets.
// Uses ethers.js to connect to RPC endpoints defined in environment variables.
// Expected env vars:
//   RPC_POLYGON_AMOY, RPC_ETHEREUM_SEPOLIA, RPC_ARBITRUM_SEPOLIA
//   ESCROW_ADDRESS - address of the escrow smart contract.
//   ESCROW_ABI - JSON ABI of the escrow contract (or load from file).

import { ethers } from 'ethers';

const NETWORKS = {
  Polygon: process.env.RPC_POLYGON_AMOY,
  Ethereum: process.env.RPC_ETHEREUM_SEPOLIA,
  Arbitrum: process.env.RPC_ARBITRUM_SEPOLIA,
};

export function escrowMode() {
  const mode = String(process.env.ESCROW_MODE || 'simulated').trim().toLowerCase();
  return ['onchain', 'disabled', 'simulated'].includes(mode) ? mode : 'simulated';
}

/**
 * Returns an ethers provider for the given network name.
 * @param {string} network - One of 'Polygon', 'Ethereum', 'Arbitrum'.
 */
function getProvider(network) {
  const rpc = NETWORKS[network];
  if (!rpc) {
    throw new Error(`RPC URL for network ${network} not configured`);
  }
  return new ethers.JsonRpcProvider(rpc);
}

/**
 * Verifies a transaction hash belongs to the escrow contract and meets criteria.
 * @param {Object} params
 * @param {string} params.txHash - Transaction hash to verify.
 * @param {string} params.network - Network name matching the order's crypto_network.
 * @param {string} params.tokenAddress - Expected token contract address (USDT/USDC/ETH).
 * @param {string} params.recipient - Expected escrow contract address.
 * @param {number} params.amount - Expected amount in smallest unit (wei or token decimals).
 * @param {number} [params.minConfirmations=3] - Minimum block confirmations.
 * @returns {Promise<Object>} verification result
 */
export async function verifyEscrowTransaction({ txHash, network, tokenAddress, recipient, amount, minConfirmations = 3 }) {
  const provider = getProvider(network);
  if (escrowMode() !== 'onchain') {
    throw new Error('On-chain escrow verification is disabled.');
  }
  // Fetch transaction receipt
  const receipt = await provider.getTransactionReceipt(txHash);
  if (!receipt) {
    throw new Error('Transaction receipt not found');
  }
  // Basic checks
  if (receipt.status !== 1) {
    throw new Error('Transaction failed on-chain');
  }
  const currentBlock = await provider.getBlockNumber();
  const confirmations = receipt.blockNumber ? currentBlock - receipt.blockNumber + 1 : 0;
  if (confirmations < minConfirmations) {
    throw new Error(`Insufficient confirmations: ${confirmations}`);
  }
  // Ensure transaction interacts with escrow contract
  if (receipt.to?.toLowerCase() !== recipient.toLowerCase()) {
    throw new Error('Transaction not destined to escrow contract');
  }
  // Decode logs to ensure correct token transfer (ERC20 Transfer event)
  const iface = new ethers.Interface([
    'event Transfer(address indexed from, address indexed to, uint256 value)',
  ]);
  const logs = receipt.logs.filter((log) => log.address.toLowerCase() === tokenAddress.toLowerCase());
  if (logs.length === 0) {
    throw new Error('No token transfer logs found for expected token');
  }
  let transferred = false;
  for (const log of logs) {
    try {
      const parsed = iface.parseLog(log);
      if (parsed.name === 'Transfer' && parsed.args.to.toLowerCase() === recipient.toLowerCase()) {
        if (parsed.args.value === BigInt(amount)) {
          transferred = true;
          break;
        }
      }
    } catch {
      // ignore parsing errors for non-matching logs
    }
  }
  if (!transferred) {
    throw new Error('Expected token transfer not found or amount mismatch');
  }
  return {
    txHash,
    network,
    confirmations,
    from: receipt.from,
    blockNumber: receipt.blockNumber,
    explorerUrl: `${getExplorerBase(network)}${txHash}`,
    verifiedAt: new Date().toISOString(),
  };
}

// Helper to get explorer base URL based on network (fallback to BLOCK_EXPLORERS map in db.js)
function getExplorerBase(network) {
  const envVar = process.env[`BLOCK_EXPLORER_${network.toUpperCase()}`];
  if (envVar) return envVar;
  // fallback to hardcoded map from db.js file
  const map = {
    Polygon: 'https://amoy.polygonscan.com/tx/',
    Ethereum: 'https://sepolia.etherscan.io/tx/',
    Arbitrum: 'https://sepolia.arbiscan.io/tx/',
  };
  return map[network] || '';
}

export function getExplorerUrl(network, txHash) {
  return `${getExplorerBase(network)}${txHash}`;
}
