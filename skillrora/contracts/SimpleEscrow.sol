// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title SimpleEscrow
 * @dev A minimal escrow contract for crypto‑only payments.
 * Supports USDT, USDC (ERC20) and ETH (native).
 * Buyer deposits funds, contract holds them until buyer calls release()
 * or a dispute is raised (not implemented in this simple version).
 */
contract SimpleEscrow {
    address public buyer;
    address public seller;
    address public token; // address(0) for native ETH
    uint256 public amount; // in wei or token smallest unit
    bool public released;
    bool public refunded;

    event Deposited(address indexed buyer, uint256 amount, address token);
    event Released(address indexed seller, uint256 amount);
    event Refunded(address indexed buyer, uint256 amount);

    modifier onlyBuyer() {
        require(msg.sender == buyer, "Only buyer can call");
        _;
    }

    /**
     * @dev Initialize the escrow with buyer, seller, token and amount.
     * Must be called right after deployment.
     */
    function init(address _buyer, address _seller, address _token, uint256 _amount) external {
        require(buyer == address(0), "Already initialized");
        buyer = _buyer;
        seller = _seller;
        token = _token;
        amount = _amount;
    }

    /**
     * @dev Buyer deposits the funds. For ERC20, caller must approve first.
     */
    function deposit() external payable onlyBuyer {
        if (token == address(0)) {
            require(msg.value == amount, "Incorrect ETH amount");
        } else {
            require(msg.value == 0, "ETH not accepted for token escrow");
            // transferFrom buyer to this contract
            (bool success, bytes memory data) = token.call(abi.encodeWithSignature("transferFrom(address,address,uint256)", buyer, address(this), amount));
            require(success && (data.length == 0 || abi.decode(data, (bool))), "Token transfer failed");
        }
        emit Deposited(buyer, amount, token);
    }

    /**
     * @dev Buyer releases funds to the seller after confirming delivery.
     */
    function release() external onlyBuyer {
        require(!released && !refunded, "Escrow already resolved");
        released = true;
        if (token == address(0)) {
            payable(seller).transfer(amount);
        } else {
            (bool success, bytes memory data) = token.call(abi.encodeWithSignature("transfer(address,uint256)", seller, amount));
            require(success && (data.length == 0 || abi.decode(data, (bool))), "Token transfer failed");
        }
        emit Released(seller, amount);
    }

    /**
     * @dev Buyer can request refund before release (optional, not used in UI yet).
     */
    function refund() external onlyBuyer {
        require(!released && !refunded, "Escrow already resolved");
        refunded = true;
        if (token == address(0)) {
            payable(buyer).transfer(amount);
        } else {
            (bool success, bytes memory data) = token.call(abi.encodeWithSignature("transfer(address,uint256)", buyer, amount));
            require(success && (data.length == 0 || abi.decode(data, (bool))), "Token transfer failed");
        }
        emit Refunded(buyer, amount);
    }
}
