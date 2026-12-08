// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/**
 * @title MilestoneEscrow
 * @dev Milestone-based escrow contract compatible with OpenZeppelin v5.
 *      Buyer deposits funds for a specific milestone ID.
 *      Funds remain locked until buyer releases them to the freelancer or admin resolves a dispute.
 */
contract MilestoneEscrow is ReentrancyGuard, Ownable {
    using SafeERC20 for IERC20;

    struct Milestone {
        address buyer;
        address freelancer;
        uint256 amount;
        uint256 commission;
        bool deposited;
        bool released;
        bool refunded;
    }

    address public immutable token;
    uint256 public commissionBps;
    uint256 public constant MAX_COMMISSION_BPS = 2000; // 20% max cap
    uint256 public totalCommissionAccrued;

    mapping(uint256 => Milestone) public milestones;
    uint256 public nextMilestoneId;

    event Deposited(uint256 indexed milestoneId, address indexed buyer, uint256 amount);
    event Released(uint256 indexed milestoneId, address indexed freelancer, uint256 amountAfterCommission);
    event Refunded(uint256 indexed milestoneId, address indexed buyer, uint256 amount);
    event CommissionChanged(uint256 newBps);
    event CommissionWithdrawn(address indexed to, uint256 amount);

    constructor(address _token, uint256 _commissionBps) Ownable(msg.sender) {
        require(_commissionBps <= MAX_COMMISSION_BPS, "Commission exceeds max");
        token = _token;
        commissionBps = _commissionBps;
    }

    function setCommissionBps(uint256 _newBps) external onlyOwner {
        require(_newBps <= MAX_COMMISSION_BPS, "Commission exceeds max");
        commissionBps = _newBps;
        emit CommissionChanged(_newBps);
    }

    function deposit(address _freelancer, uint256 _amount) external payable nonReentrant returns (uint256) {
        require(_freelancer != address(0), "Freelancer address required");
        require(_amount > 0, "Amount must be > 0");
        uint256 milestoneId = ++nextMilestoneId;
        Milestone storage m = milestones[milestoneId];
        m.buyer = msg.sender;
        m.freelancer = _freelancer;
        m.amount = _amount;
        m.commission = (_amount * commissionBps) / 10000;
        m.deposited = true;

        if (token == address(0)) {
            require(msg.value == _amount, "ETH amount mismatch");
        } else {
            require(msg.value == 0, "ETH not accepted for token escrow");
            IERC20(token).safeTransferFrom(msg.sender, address(this), _amount);
        }

        emit Deposited(milestoneId, msg.sender, _amount);
        return milestoneId;
    }

    function release(uint256 _milestoneId) external nonReentrant {
        Milestone storage m = milestones[_milestoneId];
        require(m.deposited, "Not deposited");
        require(!m.released && !m.refunded, "Already settled");
        require(msg.sender == m.buyer || msg.sender == owner(), "Only buyer or owner can release");

        uint256 amountAfterCommission = m.amount - m.commission;
        m.released = true;
        totalCommissionAccrued += m.commission;

        if (token == address(0)) {
            (bool sent, ) = m.freelancer.call{value: amountAfterCommission}("");
            require(sent, "ETH transfer failed");
        } else {
            IERC20(token).safeTransfer(m.freelancer, amountAfterCommission);
        }

        emit Released(_milestoneId, m.freelancer, amountAfterCommission);
    }

    function withdrawCommission(address _to) external onlyOwner nonReentrant {
        require(_to != address(0), "Invalid recipient");
        uint256 amount = totalCommissionAccrued;
        require(amount > 0, "No commission available");
        totalCommissionAccrued = 0;

        if (token == address(0)) {
            (bool sent, ) = payable(_to).call{value: amount}("");
            require(sent, "ETH commission transfer failed");
        } else {
            IERC20(token).safeTransfer(_to, amount);
        }

        emit CommissionWithdrawn(_to, amount);
    }

    function refund(uint256 _milestoneId) external nonReentrant {
        Milestone storage m = milestones[_milestoneId];
        require(m.deposited, "Not deposited");
        require(!m.released && !m.refunded, "Already settled");
        require(msg.sender == owner(), "Only owner/arbitrator can refund");

        m.refunded = true;
        if (token == address(0)) {
            (bool sent, ) = m.buyer.call{value: m.amount}("");
            require(sent, "ETH refund failed");
        } else {
            IERC20(token).safeTransfer(m.buyer, m.amount);
        }

        emit Refunded(_milestoneId, m.buyer, m.amount);
    }
}
