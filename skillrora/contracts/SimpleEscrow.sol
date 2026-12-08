// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title SimpleEscrow
 * @dev Minimal single-order escrow contract for USDT/USDC (ERC20) or native ETH.
 */
contract SimpleEscrow {
    address public buyer;
    address public seller;
    address public token; // address(0) for native ETH
    uint256 public amount;
    bool public deposited;
    bool public released;
    bool public refunded;
    bool private _locked;

    event Initialized(address indexed buyer, address indexed seller, address token, uint256 amount);
    event Deposited(address indexed buyer, uint256 amount, address token);
    event Released(address indexed seller, uint256 amount);
    event Refunded(address indexed buyer, uint256 amount);

    modifier onlyBuyer() {
        require(msg.sender == buyer, "Only buyer can call");
        _;
    }

    modifier nonReentrant() {
        require(!_locked, "ReentrancyGuard: reentrant call");
        _locked = true;
        _;
        _locked = false;
    }

    function init(address _buyer, address _seller, address _token, uint256 _amount) external {
        require(buyer == address(0), "Already initialized");
        require(_buyer != address(0) && _seller != address(0), "Invalid participant address");
        require(_buyer != _seller, "Buyer and seller must differ");
        require(_amount > 0, "Amount must be > 0");

        buyer = _buyer;
        seller = _seller;
        token = _token;
        amount = _amount;

        emit Initialized(_buyer, _seller, _token, _amount);
    }

    function deposit() external payable onlyBuyer nonReentrant {
        require(!deposited, "Already deposited");
        require(!released && !refunded, "Escrow already resolved");

        deposited = true;

        if (token == address(0)) {
            require(msg.value == amount, "Incorrect ETH amount");
        } else {
            require(msg.value == 0, "ETH not accepted for token escrow");
            (bool success, bytes memory data) = token.call(
                abi.encodeWithSignature("transferFrom(address,address,uint256)", buyer, address(this), amount)
            );
            require(success && (data.length == 0 || abi.decode(data, (bool))), "Token transfer failed");
        }

        emit Deposited(buyer, amount, token);
    }

    function release() external onlyBuyer nonReentrant {
        require(deposited, "Not deposited");
        require(!released && !refunded, "Escrow already resolved");

        released = true;

        if (token == address(0)) {
            (bool sent, ) = payable(seller).call{value: amount}("");
            require(sent, "ETH transfer failed");
        } else {
            (bool success, bytes memory data) = token.call(
                abi.encodeWithSignature("transfer(address,uint256)", seller, amount)
            );
            require(success && (data.length == 0 || abi.decode(data, (bool))), "Token transfer failed");
        }

        emit Released(seller, amount);
    }

    function refund() external onlyBuyer nonReentrant {
        require(deposited, "Not deposited");
        require(!released && !refunded, "Escrow already resolved");

        refunded = true;

        if (token == address(0)) {
            (bool sent, ) = payable(buyer).call{value: amount}("");
            require(sent, "ETH refund failed");
        } else {
            (bool success, bytes memory data) = token.call(
                abi.encodeWithSignature("transfer(address,uint256)", buyer, amount)
            );
            require(success && (data.length == 0 || abi.decode(data, (bool))), "Token transfer failed");
        }

        emit Refunded(buyer, amount);
    }
}
