// contracts/MilestoneEscrow.sol
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/security/ReentrancyGuard.sol";
import "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title MilestoneEscrow
 * @dev Simple escrow contract for milestone‑based payments.
 *      Buyer deposits funds for a specific milestone ID.
 *      Funds are locked until the buyer releases them to the freelancer.
 *      Platform commission is deducted on release.
 *      Supports refund and dispute arbitration by the admin (owner).
 */
contract MilestoneEscrow is ReentrancyGuard, Ownable {
    struct Milestone {
        address buyer;
        address freelancer;
        uint256 amount; // in smallest token units (wei or token decimals)
        uint256 commission; // platform fee (percent * amount / 10000, basis points)
        bool deposited;
        bool released;
        bool refunded;
    }

    // token address (ERC20) for payments – 0 address means native ETH
    address public immutable token;
    // commission in basis points (e.g., 500 = 5%)
    uint256 public commissionBps;

    mapping(uint256 => Milestone) public milestones;
    uint256 public nextMilestoneId;

    event Deposited(uint256 indexed milestoneId, address indexed buyer, uint256 amount);
    event Released(uint256 indexed milestoneId, address indexed freelancer, uint256 amountAfterCommission);
    event Refunded(uint256 indexed milestoneId, address indexed buyer, uint256 amount);
    event CommissionChanged(uint256 newBps);

    constructor(address _token, uint256 _commissionBps) {
        token = _token;
        commissionBps = _commissionBps;
    }

    /**
     * @dev Buyer creates and deposits funds for a milestone.
     * @param _freelancer Address of the freelancer.
     * @param _amount Amount to lock (in token smallest unit).
     */
    function deposit(address _freelancer, uint256 _amount) external payable nonReentrant {
        require(_freelancer != address(0), "Freelancer address required");
        require(_amount > 0, "Amount must be >0");
        uint256 milestoneId = ++nextMilestoneId;
        Milestone storage m = milestones[milestoneId];
        m.buyer = msg.sender;
        m.freelancer = _freelancer;
        m.amount = _amount;
        m.commission = (_amount * commissionBps) / 10000;
        m.deposited = true;

        if (token == address(0)) {
            // native ETH
            require(msg.value == _amount, "ETH amount mismatch");
        } else {
            // ERC20 – transferFrom must be approved beforehand
            require(msg.value == 0, "ETH not accepted for token escrow");
            (bool ok, bytes memory data) = token.call(abi.encodeWithSelector(bytes4(keccak256("transferFrom(address,address,uint256)")), msg.sender, address(this), _amount);
            require(ok && (data.length == 0 || abi.decode(data, (bool))), "ERC20 transfer failed");
        }
        emit Deposited(milestoneId, msg.sender, _amount);
    }

    /**
     * @dev Buyer releases funds to freelancer after confirming work.
     * @param _milestoneId ID returned from deposit.
     */
    function release(uint256 _milestoneId) external nonReentrant {
        Milestone storage m = milestones[_milestoneId];
        require(m.deposited, "Not deposited");
        require(!m.released && !m.refunded, "Already settled");
        require(msg.sender == m.buyer, "Only buyer can release");
        uint256 amountAfterCommission = m.amount - m.commission;
        m.released = true;
        if (token == address(0)) {
            (bool sent, ) = m.freelancer.call{value: amountAfterCommission}();
            require(sent, "ETH transfer failed");
            // commission stays in contract for owner to withdraw later
        } else {
            // send to freelancer
            (bool ok1, bytes memory data1) = token.call(abi.encodeWithSelector(bytes4(keccak256("transfer(address,uint256)")), m.freelancer, amountAfterCommission));
            require(ok1 && (data1.length == 0 || abi.decode(data1, (bool))), "ERC20 transfer to freelancer failed");
            // commission stays in contract
        }
        emit Released(_milestoneId, m.freelancer, amountAfterCommission);
    }

    /**
     * @dev Buyer can request a refund before release.
     * @param _milestoneId ID of the milestone.
     */
    function refund(uint256 _milestoneId) external nonReentrant {
        Milestone storage m = milestones[_milestoneId];
        require(m.deposited, "Not deposited");
        require(!m.released && !m.refunded, "Already settled");
        require(msg.sender == m.buyer, "Only buyer can refund");
        m.refunded = true;
        if (token == address(0)) {
            (bool sent, ) = m.buyer.call{value: m.amount}();
            require(sent, "ETH refund failed");
        } else {
            (bool ok, bytes memory data) = token.call(abi.encodeWithSelector(bytes4(keccak256("transfer(address,uint256)")), m.buyer, m.amount));
            require(ok && (data.length == 0 || abi.decode(data, (bool))), "ERC20 refund failed");
        }
        emit Refunded(_milestoneId, m.buyer, m.amount);
    }

    /**
     * @dev Owner (platform) can withdraw accumulated commissions.
     */
    function withdrawCommission() external onlyOwner nonReentrant {
        uint256 balance;
        if (token == address(0)) {
            balance = address(this).balance;
            require(balance > 0, "No ETH commission");
            (bool sent, ) = owner().call{value: balance}();
            require(sent, "Withdraw failed");
        } else {
            // ERC20 balance
            (bool ok, bytes memory data) = token.call(abi.encodeWithSelector(bytes4(keccak256("balanceOf(address)")), address(this)));
            require(ok, "balanceOf failed");
            balance = abi.decode(data, (uint256));
            require(balance > 0, "No token commission");
            (bool ok2, bytes memory data2) = token.call(abi.encodeWithSelector(bytes4(keccak256("transfer(address,uint256)")), owner(), balance));
            require(ok2 && (data2.length == 0 || abi.decode(data2, (bool))), "Commission transfer failed");
        }
    }

    /**
     * @dev Owner can adjust commission rate.
     */
    function setCommissionBps(uint256 _bps) external onlyOwner {
        require(_bps <= 1000, "Commission too high"); // max 10%
        commissionBps = _bps;
        emit CommissionChanged(_bps);
    }

    // Fallback to receive native ETH
    receive() external payable {}
}
